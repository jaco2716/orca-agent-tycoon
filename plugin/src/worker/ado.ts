// Azure DevOps, read with the user's own PAT: the PBI list (sprints, PBIs and Bugs), and every
// minute the PRs, comment threads, CI and pipelines the office shows. The organisation, projects,
// team and pipelines come from the person's config. AZURE_DEVOPS_EXT_PAT comes from the environment,
// else from ~/.zshrc, because Orca starts plugin workers without it. The PAT stays in this process
// and is never logged.
import type { Backlog, PipelineLane, PipelineRun, PrTask, RoomPr, Sprint, WorkItem } from '../protocol.ts'
import { buildRun, deploymentRun, prTaskList, remoteOf, roomPrOf, type RawBuild, type RawDeployment, type RawEval, type RawPr, type RawThread } from '../lib/devops.ts'
import type { KontorConfig, PipelineConfig } from '../lib/config.ts'
import { run } from './sources.ts'

const TYPES = ['Product Backlog Item', 'Bug']
let ORG = ''
let VSRM = ''
let P = ''
let T = ''
let PR_PROJECTS: string[] = []
let LANES: (PipelineConfig & { id: string })[] = []

/** Points everything at the person's organisation, and forgets what was cached for the old one. */
export function configureAdo(c: KontorConfig): void {
  ORG = c.adoOrg ? `https://dev.azure.com/${c.adoOrg}` : ''
  VSRM = c.adoOrg ? `https://vsrm.dev.azure.com/${c.adoOrg}` : ''
  P = encodeURIComponent(c.backlogProject)
  T = encodeURIComponent(c.backlogTeam)
  PR_PROJECTS = c.prProjects
  LANES = c.pipelines.map((p, i) => ({ ...p, id: `lane${i}` }))
  sprintCache = null
  stateCache = null
  who = null
  itemCache.clear()
  remotes.clear()
  branchPrs.clear()
}

let pat: string | null = null
let sprintCache: { at: number; sprints: Sprint[] } | null = null
let stateCache: string[] | null = null
let who: { email: string | null; id: string | null } | null = null
const itemCache = new Map<string, { at: number; items: WorkItem[] }>()

async function token(): Promise<string> {
  if (pat) return pat
  const fromShell = await run('/bin/zsh', ['-c', 'source ~/.zshrc >/dev/null 2>&1; print -rn -- $AZURE_DEVOPS_EXT_PAT'], { timeoutMs: 30_000 }).catch(() => '')
  pat = (process.env.AZURE_DEVOPS_EXT_PAT || fromShell).trim() || null
  if (!pat) throw new Error('Orca Agent Tycoon fandt ingen AZURE_DEVOPS_EXT_PAT, hverken i Orcas miljø eller i ~/.zshrc.')
  return pat
}

/** Calls the REST API under the organisation, or a full URL (release management lives on vsrm). */
async function api<R>(path: string, body?: unknown): Promise<R> {
  const url = `${path.startsWith('https://') ? path : `${ORG}/${path}`}${path.includes('api-version') ? '' : `${path.includes('?') ? '&' : '?'}api-version=7.1`}`
  const res = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`:${await token()}`).toString('base64')}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000)
  })
  // 203 is Azure DevOps' sign-in page: the PAT was not accepted.
  if (res.status === 401 || res.status === 203) {
    pat = null
    throw new Error("Azure DevOps afviste PAT'en. Er den udløbet?")
  }
  if (!res.ok) throw new Error(`Azure DevOps svarede ${res.status} på ${path.split('?')[0]}`)
  return (await res.json()) as R
}

type RawIteration = { name: string; path: string; attributes: { startDate?: string; finishDate?: string; timeFrame?: string } }

/** The next two sprints, the current one and the last five, newest first. */
async function sprints(): Promise<Sprint[]> {
  if (sprintCache && Date.now() - sprintCache.at < 10 * 60_000) return sprintCache.sprints
  const raw = await api<{ value: RawIteration[] }>(`${P}/${T}/_apis/work/teamsettings/iterations`)
  const all: Sprint[] = raw.value.map((it) => ({
    path: it.path,
    name: it.name,
    start: it.attributes.startDate ?? null,
    end: it.attributes.finishDate ?? null,
    timeFrame: it.attributes.timeFrame === 'current' || it.attributes.timeFrame === 'future' ? it.attributes.timeFrame : 'past'
  }))
  const pick = (frame: Sprint['timeFrame']) => all.filter((s) => s.timeFrame === frame)
  const list = [...pick('future').slice(0, 2).reverse(), ...pick('current'), ...pick('past').slice(-5).reverse()]
  sprintCache = { at: Date.now(), sprints: list }
  return list
}

/** Every state a PBI or Bug can have, in board order, without Removed. */
async function states(): Promise<string[]> {
  if (stateCache) return stateCache
  const lists = await Promise.all(TYPES.map((t) => api<{ value: { name: string }[] }>(`${P}/_apis/wit/workitemtypes/${encodeURIComponent(t)}/states`)))
  stateCache = [...new Set(lists.flatMap((l) => l.value.map((s) => s.name)))].filter((s) => s !== 'Removed')
  return stateCache
}

/** The PAT owner: e-mail for "Mine", identity id for PR searches and votes. Kept once it answers. */
async function identity(): Promise<{ email: string | null; id: string | null }> {
  if (who) return who
  const data = await api<{ authenticatedUser?: { id?: string; properties?: { Account?: { $value?: string } } } }>('_apis/connectionData?api-version=7.1-preview')
  who = { email: data.authenticatedUser?.properties?.Account?.$value?.toLowerCase() ?? null, id: data.authenticatedUser?.id ?? null }
  return who
}

const me = async () => (await identity().catch(() => null))?.email ?? null

type RawItem = { id: number; fields: Record<string, unknown> }

async function items(path: string, refresh: boolean): Promise<WorkItem[]> {
  const hit = itemCache.get(path)
  if (hit && !refresh && Date.now() - hit.at < 60_000) return hit.items
  const query =
    `SELECT [System.Id] FROM WorkItems WHERE [System.IterationPath] = '${path.replace(/'/g, "''")}' ` +
    `AND [System.WorkItemType] IN ('Product Backlog Item','Bug') AND [System.State] <> 'Removed' ` +
    `ORDER BY [Microsoft.VSTS.Common.BacklogPriority] ASC, [System.Id] ASC`
  const ids = (await api<{ workItems: { id: number }[] }>(`${P}/${T}/_apis/wit/wiql`, { query })).workItems.map((w) => w.id)
  const fields = ['System.Id', 'System.Title', 'System.State', 'System.WorkItemType', 'System.AssignedTo', 'System.Tags']
  const out: WorkItem[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const batch = await api<{ value: RawItem[] }>(`${P}/_apis/wit/workitemsbatch`, { ids: ids.slice(i, i + 200), fields })
    for (const w of batch.value) {
      const f = w.fields
      const who = f['System.AssignedTo'] as { uniqueName?: string; displayName?: string } | undefined
      out.push({
        id: w.id,
        type: String(f['System.WorkItemType'] ?? ''),
        title: String(f['System.Title'] ?? ''),
        state: String(f['System.State'] ?? ''),
        assignee: who?.uniqueName?.toLowerCase() ?? null,
        assigneeName: who?.displayName ?? null,
        tags: String(f['System.Tags'] ?? ''),
        url: `${ORG}/${P}/_workitems/edit/${w.id}`
      })
    }
  }
  const order = new Map(ids.map((id, i) => [id, i])) // the batch does not keep the backlog order
  out.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  itemCache.set(path, { at: Date.now(), items: out })
  return out
}

/** The sprints and the chosen sprint's PBIs; a failure comes back as `problem`, never as an error. */
export async function backlog(sprintPath: string | undefined, refresh: boolean): Promise<Backlog> {
  if (!ORG || !P || !T) return { sprints: [], sprint: null, items: [], states: [], me: null, problem: "PBI-listen er ikke sat op: angiv organisation, projekt og team under ⋯ → Opsætning." }
  try {
    const list = await sprints()
    const chosen = list.find((s) => s.path === sprintPath) ?? list.find((s) => s.timeFrame === 'current') ?? list[0] ?? null
    const [all, who, found] = await Promise.all([states(), me(), chosen ? items(chosen.path, refresh) : Promise.resolve([])])
    return { sprints: list, sprint: chosen?.path ?? null, items: found, states: all, me: who, problem: null }
  } catch (e) {
    return {
      sprints: sprintCache?.sprints ?? [],
      sprint: sprintPath ?? null,
      items: [],
      states: stateCache ?? [],
      me: who?.email ?? null,
      problem: String((e as Error)?.message ?? e).slice(0, 200)
    }
  }
}

// ---------- PRs, CI and pipelines for the office ----------

/** A room as the poll needs it: which checkout and branch. */
export interface RoomRef {
  id: string
  path: string
  branch: string
}

export interface DevOpsSnapshot {
  /** Per room id. */
  prs: Record<string, RoomPr>
  tasks: PrTask[]
  pipelines: PipelineLane[]
  /** Per PBI id. */
  pbiStates: Record<string, string>
  problem: string | null
}

const remotes = new Map<string, { project: string; repo: string } | null>()
const branchPrs = new Map<string, { at: number; pr: RawPr | null }>()

async function remote(path: string): Promise<{ project: string; repo: string } | null> {
  if (!remotes.has(path)) {
    const url = await run('/usr/bin/git', ['-C', path, 'remote', 'get-url', 'origin']).catch(() => '')
    remotes.set(path, remoteOf(url.trim()))
  }
  return remotes.get(path) ?? null
}

/** The PR of a room's branch: from the lists already fetched, else the newest PR of that branch (kept 5 min). */
async function prOfBranch(room: RoomRef, listed: readonly RawPr[]): Promise<RawPr | null> {
  const where = await remote(room.path)
  if (!where || !room.branch) return null
  const ref = `refs/heads/${room.branch}`
  const known = listed.find((pr) => pr.sourceRefName === ref && pr.repository.name.toLowerCase() === where.repo.toLowerCase())
  if (known) return known
  const key = `${where.project}/${where.repo}/${ref}`
  const hit = branchPrs.get(key)
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.pr
  const found = await api<{ value: RawPr[] }>(
    `${encodeURIComponent(where.project)}/_apis/git/repositories/${encodeURIComponent(where.repo)}/pullrequests` +
      `?searchCriteria.sourceRefName=${encodeURIComponent(ref)}&searchCriteria.status=all&$top=1`
  )
  const pr = found.value[0] ?? null
  branchPrs.set(key, { at: Date.now(), pr })
  return pr
}

async function detail(pr: RawPr): Promise<{ threads: RawThread[]; evals: RawEval[] }> {
  const p = encodeURIComponent(pr.repository.project.name)
  const artifact = encodeURIComponent(`vstfs:///CodeReview/CodeReviewId/${pr.repository.project.id}/${pr.pullRequestId}`)
  const [threads, evals] = await Promise.all([
    api<{ value: RawThread[] }>(`${p}/_apis/git/repositories/${pr.repository.id}/pullRequests/${pr.pullRequestId}/threads`),
    api<{ value: RawEval[] }>(`${p}/_apis/policy/evaluations?artifactId=${artifact}&api-version=7.1-preview.1`)
  ])
  return { threads: threads.value, evals: evals.value }
}

/** The newest four runs per conveyor belt. */
async function lanes(): Promise<PipelineLane[]> {
  return Promise.all(
    LANES.map(async (lane) => {
      const project = encodeURIComponent(lane.project)
      let runs: PipelineRun[]
      if (lane.builds) {
        const r = await api<{ value: RawBuild[] }>(`${project}/_apis/build/builds?definitions=${lane.builds.join(',')}&$top=4&queryOrder=queueTimeDescending`)
        runs = r.value.map(buildRun)
      } else {
        const r = await api<{ value: RawDeployment[] }>(`${VSRM}/${project}/_apis/release/deployments?definitionId=${lane.release}&$top=8&queryOrder=descending`)
        runs = r.value.filter((d) => d.deploymentStatus !== 'notDeployed' && d.deploymentStatus !== 'undefined').map((d) => deploymentRun(ORG, lane.project, d))
      }
      return { id: lane.id, name: lane.name, runs: runs.sort((a, b) => b.at - a.at).slice(0, 4) }
    })
  )
}

async function pbiStatesOf(ids: readonly number[]): Promise<Record<string, string>> {
  if (!ids.length) return {}
  const r = await api<{ value: (RawItem | null)[] }>('_apis/wit/workitemsbatch', { ids: ids.slice(0, 200), fields: ['System.State'], errorPolicy: 'Omit' })
  return Object.fromEntries(r.value.filter((w): w is RawItem => !!w).map((w) => [w.id, String(w.fields['System.State'] ?? '')]))
}

/**
 * One look at Azure DevOps for the office: the rooms' PRs with CI, reviews and threads, what waits
 * for you, the pipelines and the rooms' PBI states. A part that fails keeps what `prev` had, so one
 * failed call never empties the office; the first failure comes back as `problem`.
 */
export async function devops(rooms: readonly RoomRef[], pbis: readonly number[], prev: DevOpsSnapshot): Promise<DevOpsSnapshot> {
  if (!ORG) return { prs: {}, tasks: [], pipelines: [], pbiStates: {}, problem: null }
  const errors: string[] = []
  const failed = (e: unknown) => errors.push(String((e as Error)?.message ?? e).slice(0, 200))
  const guard = <R>(p: Promise<R>, fallback: R): Promise<R> =>
    p.catch((e) => {
      failed(e)
      return fallback
    })
  let partial = false // the PR lists or a PR's details are missing: keep the previous tasks
  const meId = (await guard(identity(), null))?.id ?? null
  if (!meId) partial = true
  const search = async (project: string, role: 'creatorId' | 'reviewerId'): Promise<RawPr[]> => {
    if (!meId) return []
    try {
      const url = `${encodeURIComponent(project)}/_apis/git/pullrequests?searchCriteria.status=active&searchCriteria.${role}=${meId}&$top=100`
      return (await api<{ value: RawPr[] }>(url)).value
    } catch (e) {
      failed(e)
      partial = true
      return []
    }
  }
  const [mine, toReview] = await Promise.all([
    Promise.all(PR_PROJECTS.map((p) => search(p, 'creatorId'))).then((l) => l.flat()),
    Promise.all(PR_PROJECTS.map((p) => search(p, 'reviewerId'))).then((l) => l.flat())
  ])
  const roomPrs = await Promise.all(
    rooms.map(async (r): Promise<{ ok: boolean; pr: RawPr | null }> => {
      try {
        return { ok: true, pr: await prOfBranch(r, [...mine, ...toReview]) }
      } catch (e) {
        failed(e)
        return { ok: false, pr: null }
      }
    })
  )

  // Threads and CI only for open PRs: yours, and the rooms'.
  const open = new Map<number, RawPr>()
  for (const pr of [...mine, ...roomPrs.map((x) => x.pr)]) if (pr && pr.status === 'active') open.set(pr.pullRequestId, pr)
  const details = new Map(await Promise.all([...open.values()].map(async (pr) => [pr.pullRequestId, await guard(detail(pr), null)] as const)))
  const before = new Map(Object.values(prev.prs).map((p) => [p.id, p]))
  const asRoom = (pr: RawPr): RoomPr => {
    if (open.has(pr.pullRequestId) && !details.get(pr.pullRequestId)) {
      partial = true
      const old = before.get(pr.pullRequestId)
      if (old) return old
    }
    return roomPrOf(ORG, pr, details.get(pr.pullRequestId) ?? null, meId)
  }

  const prs: Record<string, RoomPr> = {}
  rooms.forEach((r, i) => {
    const { ok, pr } = roomPrs[i]
    const known = ok ? (pr ? asRoom(pr) : null) : prev.prs[r.id]
    if (known) prs[r.id] = known
  })
  const mineNow = mine.map((pr) => ({ pr, room: asRoom(pr) }))
  const tasks = partial ? prev.tasks : prTaskList(ORG, mineNow, toReview, meId)
  const [pipelines, pbiStates] = await Promise.all([guard(lanes(), prev.pipelines), guard(pbiStatesOf(pbis), prev.pbiStates)])
  return { prs, tasks, pipelines, pbiStates, problem: errors[0] ?? null }
}
