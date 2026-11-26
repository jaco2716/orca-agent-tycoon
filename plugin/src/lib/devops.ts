// Pure readers for Azure DevOps answers: a PR's CI, reviews and comment threads, what waits for you,
// and pipeline runs. The worker fetches (worker/ado.ts); this decides what it means.
import type { Agent, Gate, PipelineRun, PrTask, RoomPr, World } from '../protocol.ts'

export type RawReviewer = { id?: string; vote?: number; isContainer?: boolean }
export type RawPr = {
  pullRequestId: number
  title: string
  status: string
  isDraft?: boolean
  sourceRefName: string
  creationDate: string
  createdBy: { id?: string; displayName?: string }
  reviewers?: RawReviewer[]
  repository: { id: string; name: string; project: { id: string; name: string } }
}
export type RawEval = { status: string; configuration: { isEnabled?: boolean; type: { displayName: string } } }
export type RawThread = {
  status?: string
  isDeleted?: boolean
  comments?: { commentType?: string; isDeleted?: boolean; author?: { id?: string } }[]
}

/** Project and repo of an Azure DevOps remote (https or ssh), or null for anything else. */
export function remoteOf(url: string): { project: string; repo: string } | null {
  const https = /dev\.azure\.com\/[^/]+\/([^/]+)\/_git\/([^/?#]+)/.exec(url)
  const ssh = /ssh\.dev\.azure\.com:v3\/[^/]+\/([^/]+)\/([^/?#]+)/.exec(url)
  const m = https ?? ssh
  return m ? { project: decodeURIComponent(m[1]), repo: decodeURIComponent(m[2]).replace(/\.git$/, '') } : null
}

/** Build policies only, enabled ones; a rejection wins, then running, then queued. */
export function ciOf(evals: readonly RawEval[]): RoomPr['ci'] {
  const builds = evals.filter((e) => e.configuration.type.displayName === 'Build' && e.configuration.isEnabled !== false).map((e) => e.status)
  if (!builds.length) return 'none'
  if (builds.includes('rejected')) return 'failed'
  if (builds.includes('running')) return 'running'
  if (builds.includes('queued')) return 'queued'
  return 'ok'
}

/** ADO votes: 10 approved, 5 approved with suggestions, -5 waiting for the author, -10 rejected. */
export function reviewOf(reviewers: readonly RawReviewer[] = []): { review: RoomPr['review']; approvals: number } {
  const votes = reviewers.map((r) => r.vote ?? 0)
  const approvals = reviewers.filter((r) => !r.isContainer && (r.vote ?? 0) >= 5).length
  const review = votes.includes(-10) ? 'rejected' : votes.includes(-5) ? 'waiting' : votes.some((v) => v >= 5) ? 'approved' : 'none'
  return { review, approvals }
}

/** Open threads people wrote, and those whose last comment is someone else's. */
export function threadsOf(threads: readonly RawThread[], me: string | null): { threads: number; unanswered: number } {
  const open = threads.filter(
    (t) => !t.isDeleted && t.comments?.[0]?.commentType === 'text' && (t.status === 'active' || t.status === 'pending')
  )
  const unanswered = open.filter((t) => {
    const last = (t.comments ?? []).filter((c) => !c.isDeleted).at(-1)
    return !!last && last.author?.id !== me
  }).length
  return { threads: open.length, unanswered }
}

export function prUrl(org: string, pr: RawPr): string {
  const { project, name } = pr.repository
  return `${org}/${encodeURIComponent(project.name)}/_git/${encodeURIComponent(name)}/pullrequest/${pr.pullRequestId}`
}

export function roomPrOf(
  org: string,
  pr: RawPr,
  detail: { evals: readonly RawEval[]; threads: readonly RawThread[] } | null,
  me: string | null
): RoomPr {
  const status = pr.status === 'completed' || pr.status === 'abandoned' ? pr.status : pr.isDraft ? 'draft' : 'active'
  return {
    id: pr.pullRequestId,
    title: pr.title,
    url: prUrl(org, pr),
    status,
    ci: detail ? ciOf(detail.evals) : 'none',
    ...reviewOf(pr.reviewers),
    ...(detail ? threadsOf(detail.threads, me) : { threads: 0, unanswered: 0 }),
    mine: !!me && pr.createdBy.id === me
  }
}

/**
 * What waits for you in Azure DevOps, most urgent first: red CI on your PRs, reviews you have not
 * voted on (not drafts, not your own), then your PRs with comments you have not answered.
 */
export function prTaskList(
  org: string,
  mine: readonly { pr: RawPr; room: RoomPr }[],
  toReview: readonly RawPr[],
  me: string | null
): PrTask[] {
  const task = (kind: PrTask['kind'], pr: RawPr): PrTask => ({
    kind,
    prId: pr.pullRequestId,
    title: pr.title,
    repo: pr.repository.name,
    url: prUrl(org, pr),
    author: pr.createdBy.displayName ?? null,
    since: Date.parse(pr.creationDate) || 0
  })
  const red = mine.filter((m) => m.room.ci === 'failed' && m.room.status === 'active').map((m) => task('ci', m.pr))
  const review = toReview
    .filter((pr) => !pr.isDraft && pr.createdBy.id !== me && pr.reviewers?.some((r) => r.id === me && (r.vote ?? 0) === 0))
    .map((pr) => task('review', pr))
  const comments = mine
    .filter((m) => m.room.unanswered > 0 && m.room.ci !== 'failed' && m.room.status !== 'completed')
    .map((m) => task('comments', m.pr))
  const byAge = (a: PrTask, b: PrTask) => a.since - b.since
  return [...red.sort(byAge), ...review.sort(byAge), ...comments.sort(byAge)]
}

const time = (...values: (string | null | undefined)[]) => values.map((v) => (v ? Date.parse(v) : NaN)).find((t) => Number.isFinite(t)) ?? 0

export type RawBuild = {
  id: number
  status?: string
  result?: string
  buildNumber?: string
  queueTime?: string
  startTime?: string
  finishTime?: string
  requestedFor?: { displayName?: string }
  templateParameters?: Record<string, string>
  _links?: { web?: { href?: string } }
}

/** A build of a YAML pipeline (the app's store and EAS builds). */
export function buildRun(b: RawBuild): PipelineRun {
  const result = b.result ?? ''
  const status: PipelineRun['status'] =
    b.status === 'completed'
      ? result === 'succeeded' || result === 'partiallySucceeded'
        ? 'succeeded'
        : result === 'canceled'
          ? 'canceled'
          : 'failed'
      : b.status === 'notStarted'
        ? 'queued'
        : 'running'
  const params = b.templateParameters ?? {}
  return {
    id: `b${b.id}`,
    name: b.buildNumber ?? String(b.id),
    stage: [params.environment, params.platform].filter(Boolean).join(' ') || '–',
    status,
    at: time(b.finishTime, b.startTime, b.queueTime),
    by: b.requestedFor?.displayName ?? null,
    url: b._links?.web?.href ?? ''
  }
}

export type RawDeployment = {
  id: number
  deploymentStatus?: string
  queuedOn?: string
  startedOn?: string
  completedOn?: string
  releaseEnvironment?: { name?: string }
  release?: { id?: number; name?: string }
  requestedFor?: { displayName?: string }
}

/** A deployment of a classic release to one stage; undeployed stages are left out by the caller. */
export function deploymentRun(org: string, project: string, d: RawDeployment): PipelineRun {
  const s = d.deploymentStatus ?? ''
  const status: PipelineRun['status'] =
    s === 'succeeded' || s === 'partiallySucceeded' ? 'succeeded' : s === 'failed' ? 'failed' : s === 'inProgress' ? 'running' : 'canceled'
  return {
    id: `d${d.id}`,
    name: d.release?.name ?? String(d.id),
    stage: d.releaseEnvironment?.name ?? '–',
    status,
    at: time(d.completedOn, d.startedOn, d.queuedOn),
    by: d.requestedFor?.displayName ?? null,
    url: `${org}/${encodeURIComponent(project)}/_releaseProgress?_a=release-pipeline-progress&releaseId=${d.release?.id ?? ''}`
  }
}

/** Runs that failed since the last look: not failed before, and finished in the last 15 minutes. */
export function newFailures(prev: ReadonlyMap<string, PipelineRun['status']>, runs: readonly PipelineRun[], now: number): PipelineRun[] {
  return runs.filter((r) => r.status === 'failed' && prev.get(r.id) !== 'failed' && now - r.at < 15 * 60_000)
}

export const TASK_LABEL: Record<PrTask['kind'], string> = {
  ci: 'Rød CI på din PR',
  review: 'Review',
  comments: 'Svar på kommentarer'
}

export type QueueItem =
  | { key: string; agent: Agent; task?: undefined; gate?: undefined }
  | { key: string; task: PrTask; agent?: undefined; gate?: undefined }
  | { key: string; gate: Gate; coordinatorKey: string; agent?: undefined; task?: undefined }

/**
 * Your skranke: agents waiting for permission, then with a question, then finished ones you have not
 * seen (oldest first in each), then decisions a coordinator waits for, then PR tasks.
 */
export function queueOf(world: Pick<World, 'agents' | 'prTasks' | 'orchestrations'>): QueueItem[] {
  const rank = (a: Agent) => (a.state === 'blocked' ? 0 : a.state === 'waiting' ? 1 : 2)
  const agents = world.agents
    .filter((a) => !a.outside && (a.state === 'blocked' || a.state === 'waiting' || a.unseen))
    .sort((a, b) => rank(a) - rank(b) || a.since - b.since)
  const gates = world.orchestrations.flatMap((o) => o.gates.map((gate) => ({ key: `gate:${gate.id}`, gate, coordinatorKey: o.coordinatorKey })))
  return [
    ...agents.map((agent) => ({ key: agent.key, agent })),
    ...gates.sort((a, b) => a.gate.since - b.gate.since),
    ...world.prTasks.map((task) => ({ key: `pr:${task.kind}:${task.prId}`, task }))
  ]
}
