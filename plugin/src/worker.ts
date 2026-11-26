// The plugin's worker: reads Orca and ~/.claude, keeps the day's log, answers the panel and keeps the
// status bar item current. Orca keeps it running while the plugin is enabled (it has a status bar
// item), so the status bar stays live with the panel closed.
import { existsSync, promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import type { OrcaWorkerApi } from 'orca/worker'
import type { ActionResult, Agent, AgentState, DayHistory, Effort, NewRoomInput, OfficeEvent, Orchestration, PipelineRun, QuickAction, RepoInfo, Robot, RoomGit, Settings, TodayStats, World } from './protocol.ts'
import { newFailures, queueOf, TASK_LABEL } from './lib/devops.ts'
import { achievementList, blockedCount, diffStates, maxConcurrent, newAchievements, standupText, workingMinutes } from './lib/history.ts'
import { canTakeTask, isFeatureBranch, QUICK_LABEL, quickPrompt, validBase, validRoomName } from './lib/rooms.ts'
import { DEFAULT_CONFIG, parseConfig, type KontorConfig } from './lib/config.ts'
import { dayKey, pbiOf } from './lib/text.ts'
import { liveRuns, orchestrationOf } from './lib/orchestration.ts'
import { applySeen, buildWorld, type PsWorktree, type SessionInfo, type TerminalInfo } from './lib/world.ts'
import { backlog, configureAdo, devops, type DevOpsSnapshot, type RoomRef } from './worker/ado.ts'
import {
  automations,
  botIdOf,
  BOTS_DIR,
  copyToClipboard,
  ensureOpsFolder,
  gitStatus,
  helpersOf,
  launchClaude,
  liveSessions,
  openDevOps,
  orcaEnv,
  orcaJson,
  orchestrationGates,
  orchestrationRuns,
  orchestrationWorkers,
  repoList,
  transcriptPath,
  Transcripts
} from './worker/sources.ts'

const PLUGIN_KEY = 'local.kontoret'
// Lives beside the plugin folder (in the repo root), so opening it as a tab adds the repo as a
// workspace rather than changing the plugin's own approved files.
const KONTOR_FILE = fileURLToPath(new URL('../../OrcaAgentTycoon.kontor', import.meta.url))
// The person's setup, beside the plugin folder like the .kontor file, and kept out of git.
const CONFIG_FILE = fileURLToPath(new URL('../../orca-agent-tycoon.config.json', import.meta.url))
const DEFAULTS: Settings = { privacy: false, sound: false, sleepAfterMinutes: 30, ghostAfterHours: 24 }
const BUSY_MS = 4_000
const IDLE_MS = 20_000
const MIN_GAP_MS = 2_000
const GIT_MS = 30_000
const DEVOPS_MS = 60_000
const KEEP_DAYS = 14

type SessionCount = { toolCalls: number; tests: number; pushes: number; tokens: number; byTool: Record<string, number> }
type DayCounters = { perSession: Record<string, SessionCount>; subagents: string[]; sentHome: number }
/** Tool calls a session made before today (`base`) plus today's count, so restarts never double count. */
type ToolTotal = { base: number; day: string; today: number; seen: number }

const ok = (message: string): ActionResult => ({ ok: true, message })
const fail = (message: string): ActionResult => ({ ok: false, message })

let timer: ReturnType<typeof setTimeout> | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null
let gitTimer: ReturnType<typeof setTimeout> | null = null
let devopsTimer: ReturnType<typeof setTimeout> | null = null
let flush: (() => Promise<void>) | null = null

export default function activate(orca: OrcaWorkerApi): void {
  const transcripts = new Transcripts()
  let settings: Settings = { ...DEFAULTS }
  let world: World | null = null
  let sessions: SessionInfo[] = []
  let lastPosted = ''
  let statusShown = ''
  let prev = new Map<string, AgentState>()
  const compacted = new Map<string, number>()
  let first = true
  let day = dayKey(Date.now())
  let history: DayHistory = { day, entries: [], meta: {} }
  let counters: DayCounters = { perSession: {}, subagents: [], sentHome: 0 }
  let totals: Record<string, ToolTotal> = {}
  let unlocked: Record<string, number> = {}
  let hidden: Record<string, number> = {}
  let robots: Robot[] = []
  let repos: RepoInfo[] = []
  let robotsAt = 0
  let dueAt = 0
  let lastRefreshAt = 0
  let running: Promise<World> | null = null
  let worktrees: PsWorktree[] = []
  let git: Record<string, RoomGit> = {}
  let ado: DevOpsSnapshot = { prs: {}, tasks: [], pipelines: [], pbiStates: {}, problem: null }
  let runStatus: Map<string, PipelineRun['status']> | null = null
  /** What each PBI has cost, and per session the tokens and prompts already counted today. */
  let effort: Record<string, Effort> = {}
  let tokensSeen: Record<string, { day: string; last: number; prompts?: number }> = {}
  /** Agent key -> when you last had its workspace open; null until loaded, and on the very first run. */
  let seen: Record<string, number> | null = null
  /** Orca bot ids by folder path, read once per folder. */
  const bots: Record<string, string> = {}
  let orchestrations: Orchestration[] = []
  let effortAt = 0
  let lastNext: string | null = null
  let queueKeys = ''

  const asRecord = <T>(value: unknown, fallback: T): T => (value && typeof value === 'object' ? (value as T) : fallback)

  async function loadSettings(): Promise<void> {
    const s = await orca.settings.get().catch(() => ({}))
    settings = { ...DEFAULTS, ...(s as Partial<Settings>) }
  }

  let config: KontorConfig = DEFAULT_CONFIG
  /** No config file yet: the panel asks for the setup. */
  let setup = false
  const opsDir = () => (config.opsFolder ? config.opsFolder.replace(/^~(?=\/|$)/, homedir()) : null)

  function useConfig(next: KontorConfig): void {
    config = next
    configureAdo(next)
    const dir = opsDir()
    if (dir)
      void ensureOpsFolder(dir)
        .then(() => schedule(500))
        .catch((e) => orca.log(`Driftsrummet kunne ikke oprettes: ${e}`))
  }

  async function loadConfig(): Promise<void> {
    const raw = await fs.readFile(CONFIG_FILE, 'utf8').catch(() => null)
    setup = raw == null
    let parsed: unknown = {}
    try {
      parsed = raw ? JSON.parse(raw) : {}
    } catch (e) {
      orca.log(`orca-agent-tycoon.config.json kunne ikke læses: ${e}`)
    }
    useConfig(parseConfig(parsed))
  }

  const loaded = (async () => {
    await loadSettings()
    await loadConfig()
    history = asRecord(await orca.storage.get(`history:${day}`), history)
    counters = asRecord(await orca.storage.get(`counters:${day}`), counters)
    totals = asRecord(await orca.storage.get('totals'), totals)
    unlocked = asRecord(await orca.storage.get('unlocked'), unlocked)
    hidden = asRecord(await orca.storage.get('hidden'), hidden)
    // V2 (20/11): tokens without cache reads, plus your time and prompts, so the old totals start over.
    effort = asRecord(await orca.storage.get('effortV2'), effort)
    tokensSeen = asRecord(await orca.storage.get('tokensSeenV2'), tokensSeen)
    for (const old of ['effort', 'tokensSeen']) await orca.storage.delete(old)
    const stored = await orca.storage.get('seen')
    seen = stored && typeof stored === 'object' ? (stored as Record<string, number>) : null
  })().catch((e) => orca.log(`Kunne ikke læse gemte data: ${e}`))

  async function save(): Promise<void> {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = null
    await orca.storage.set(`history:${day}`, history as never)
    await orca.storage.set(`counters:${day}`, counters as never)
    await orca.storage.set('totals', totals as never)
    await orca.storage.set('unlocked', unlocked)
    await orca.storage.set('hidden', hidden)
    await orca.storage.set('effortV2', effort as never)
    await orca.storage.set('tokensSeenV2', tokensSeen as never)
    if (seen) await orca.storage.set('seen', seen)
  }
  flush = save
  const saveSoon = () => {
    saveTimer ??= setTimeout(() => void save().catch((e) => orca.log(`Kunne ikke gemme: ${e}`)), 10_000)
  }

  async function newDay(now: number): Promise<void> {
    const today = dayKey(now)
    if (today === day) return
    await save()
    day = today
    history = { day, entries: [], meta: {} }
    counters = { perSession: {}, subagents: [], sentHome: 0 }
    prev = new Map() // ongoing agents get a first entry in the new day's log
    const cutoff = dayKey(now - KEEP_DAYS * 86_400_000)
    for (const key of await orca.storage.keys()) {
      const m = /^(history|counters):(\d{4}-\d{2}-\d{2})$/.exec(key)
      if (m && m[2] < cutoff) await orca.storage.delete(key)
    }
    for (const [id, t] of Object.entries(totals)) if (now - t.seen > 30 * 86_400_000) delete totals[id]
    for (const [key, at] of Object.entries(hidden)) if (now - at > 7 * 86_400_000) delete hidden[key]
    for (const [key, at] of Object.entries(seen ?? {})) if (now - at > 7 * 86_400_000) delete seen![key]
    tokensSeen = {} // a transcript's token counter starts over each day
  }

  /**
   * Adds the time since the last refresh to each agent's PBI, as work or as waiting for you (at most a
   * minute, so a sleeping Mac adds nothing), and the tokens and prompts its session added since then.
   */
  function countEffort(w: World, now: number): void {
    const step = effortAt ? Math.min(now - effortAt, 60_000) : 0
    effortAt = now
    const pbiOfRoom = new Map(w.rooms.filter((r) => r.pbi != null).map((r) => [r.id, String(r.pbi)]))
    for (const a of w.agents) {
      const pbi = a.roomId ? pbiOfRoom.get(a.roomId) : undefined
      if (!pbi) continue
      const e = (effort[pbi] ??= { ms: 0, waitMs: 0, prompts: 0, tokens: 0, since: now })
      if (a.state === 'working') e.ms += step
      else if (a.unseen || a.state === 'blocked' || a.state === 'waiting') e.waitMs += step
      const t = sessions.find((s) => s.sessionId === a.sessionId)?.transcript
      if (!a.sessionId || !t) continue
      const before = tokensSeen[a.sessionId]
      const last = before?.day === day ? before.last : 0
      const prompts = before?.day === day ? (before.prompts ?? 0) : 0
      if (t.tokens > last) e.tokens += t.tokens - last
      if (t.prompts > prompts) e.prompts += t.prompts - prompts
      tokensSeen[a.sessionId] = { day, last: Math.max(last, t.tokens), prompts: Math.max(prompts, t.prompts) }
    }
  }

  function bumpTotal(sessionId: string, today: number, now: number): void {
    const t = (totals[sessionId] ??= { base: 0, day, today: 0, seen: now })
    if (t.day !== day) {
      t.base += t.today
      t.day = day
      t.today = 0
    }
    t.today = Math.max(t.today, today)
    t.seen = now
  }

  function stats(now: number): TodayStats {
    const all = Object.values(counters.perSession)
    const sum = (pick: (c: SessionCount) => number) => all.reduce((n, c) => n + pick(c), 0)
    const byTool: Record<string, number> = {}
    for (const c of all) for (const [tool, n] of Object.entries(c.byTool)) byTool[tool] = (byTool[tool] ?? 0) + n
    return {
      day,
      toolCalls: sum((c) => c.toolCalls),
      topTools: Object.entries(byTool)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([tool, count]) => ({ tool, count })),
      tests: sum((c) => c.tests),
      pushes: sum((c) => c.pushes),
      subagents: counters.subagents.length,
      maxConcurrent: maxConcurrent(history.entries, now),
      workingMinutes: workingMinutes(history.entries, now),
      blockedCount: blockedCount(history.entries),
      tokens: sum((c) => c.tokens),
      sentHome: counters.sentHome
    }
  }

  async function readSessions(now: number): Promise<SessionInfo[]> {
    const raw = await liveSessions()
    const env = await orcaEnv(raw.map((s) => s.pid))
    const out: SessionInfo[] = []
    const paths = new Set<string>()
    for (const s of raw) {
      const path = transcriptPath(s.cwd, s.sessionId)
      paths.add(path)
      const transcript = await transcripts.read(path, now).catch(() => null)
      const helpers = await helpersOf(s.cwd, s.sessionId, now)
      for (const id of helpers.today) if (!counters.subagents.includes(id)) counters.subagents.push(id)
      if (transcript) {
        const { toolCalls, tests, pushes, tokens, byTool } = transcript
        counters.perSession[s.sessionId] = { toolCalls, tests, pushes, tokens, byTool: { ...byTool } }
        bumpTotal(s.sessionId, toolCalls, now)
      }
      const e = env.get(s.pid)
      out.push({
        pid: s.pid,
        sessionId: s.sessionId,
        cwd: s.cwd,
        name: s.name ?? null,
        status: s.status ?? null,
        entrypoint: s.entrypoint ?? null,
        updatedAt: s.statusUpdatedAt ?? s.updatedAt ?? null,
        pane: e?.pane ?? null,
        handle: e?.handle ?? null,
        workspaceId: e?.workspaceId ?? null,
        transcript,
        helpers: helpers.active
      })
    }
    transcripts.keepOnly(paths)
    return out
  }

  function roomName(w: World, agent: Agent): string {
    const room = w.rooms.find((r) => r.id === agent.roomId)
    return room ? `${room.repo} · ${room.label}` : 'Udenfor Orca'
  }

  function updateStatusBar(w: World): void {
    const count = (s: AgentState) => w.agents.filter((a) => a.state === s).length
    const [working, blocked, waiting] = [count('working'), count('blocked'), count('waiting')]
    const turn = w.agents.filter((a) => a.unseen).length
    const gates = w.orchestrations.reduce((n, o) => n + o.gates.length, 0)
    const tasks = w.prTasks.length
    const text = [
      `${working} arbejder`,
      turn ? `${turn} din tur` : '',
      blocked + waiting ? `${blocked + waiting} venter` : '',
      gates ? `${gates} ${gates === 1 ? 'beslutning' : 'beslutninger'}` : '',
      tasks ? `${tasks} PR` : ''
    ]
      .filter(Boolean)
      .join(' · ')
    const tone = blocked ? 'danger' : waiting || turn || gates || tasks ? 'warning' : working ? 'accent' : 'neutral'
    const queue = queueOf(w).slice(0, 6)
    const tooltip = queue.length
      ? `Venter på dig: ${queue.map((q) => (q.agent ? q.agent.title : q.gate ? `Beslutning: ${q.gate.question}` : `${TASK_LABEL[q.task.kind]} !${q.task.prId}`)).join(', ')}. Klik for at tage den næste.`
      : 'Orca Agent Tycoon: ingen venter på dig.'
    const shown = `${text}|${tone}|${tooltip}`
    if (shown === statusShown) return
    statusShown = shown
    void orca.host.call('statusBar.update', { id: 'kontoret', text, tone, tooltip }).catch(() => (statusShown = ''))
  }

  async function refreshOnce(): Promise<World> {
    await loaded
    const now = Date.now()
    lastRefreshAt = now
    await newDay(now)
    let problem: string | null = null
    const [ps, terms] = await Promise.all([
      orcaJson<{ worktrees?: PsWorktree[] }>(['worktree', 'ps']).catch((e) => {
        problem = `Orca svarede ikke (${String(e?.message ?? e).slice(0, 120)})`
        return { worktrees: [] as PsWorktree[] }
      }),
      orcaJson<{ terminals?: TerminalInfo[] }>(['terminal', 'list']).catch(() => ({ terminals: [] as TerminalInfo[] }))
    ])
    if (now - robotsAt > 60_000) {
      ;[robots, repos] = await Promise.all([automations().catch(() => robots), repoList().catch(() => repos)])
      robotsAt = now
    }
    sessions = await readSessions(now)
    worktrees = ps.worktrees ?? []
    for (const wt of worktrees) {
      if (!wt.path?.startsWith(`${BOTS_DIR}/`) || bots[wt.path]) continue
      const id = await botIdOf(wt.path)
      if (id) bots[wt.path] = id
    }
    const toolTotals = Object.fromEntries(Object.entries(totals).map(([id, t]) => [id, t.base + t.today]))
    const base = buildWorld({
      now,
      worktrees,
      terminals: terms.terminals ?? [],
      sessions,
      robots,
      repos,
      toolTotals,
      hidden: new Map(Object.entries(hidden)),
      settings,
      stats: stats(now),
      achievements: achievementList(unlocked),
      problem,
      prs: ado.prs,
      pbiStates: ado.pbiStates,
      prTasks: ado.tasks,
      pipelines: ado.pipelines,
      adoProblem: ado.problem,
      git,
      effort,
      opsPath: opsDir(),
      config,
      setup,
      bots,
      orchestrations
    })
    if (!seen) seen = Object.fromEntries(base.agents.map((a) => [a.key, now])) // first run: what is already finished counts as seen
    applySeen(base, seen, now)
    countEffort(base, now)

    const entries = diffStates(prev, base.agents, now)
    const events: OfficeEvent[] = []
    for (const e of entries) {
      if (!first && e.s === 'done' && prev.get(e.k) === 'working') events.push({ type: 'done', key: e.k })
      if (!first && e.s === 'blocked') events.push({ type: 'blocked', key: e.k })
    }
    history.entries.push(...entries)
    prev = new Map(base.agents.map((a) => [a.key, a.state]))
    for (const a of base.agents) {
      history.meta[a.key] = { title: a.title, room: roomName(base, a) }
      if (a.compactedAt && compacted.get(a.key) !== a.compactedAt) {
        if (compacted.has(a.key) && now - a.compactedAt < 120_000) events.push({ type: 'compacted', key: a.key })
        compacted.set(a.key, a.compactedAt)
      }
    }

    const today = stats(now)
    for (const id of newAchievements(unlocked, { stats: today, agents: base.agents, entries: history.entries, now })) {
      unlocked[id] = now
      const title = achievementList(unlocked).find((a) => a.id === id)?.title ?? id
      if (!first) events.push({ type: 'achievement', id, title })
    }
    const next: World = { ...base, stats: today, achievements: achievementList(unlocked) }
    world = next
    first = false
    saveSoon()

    const posted = JSON.stringify({ ...next, at: 0 })
    if (posted !== lastPosted) {
      lastPosted = posted
      orca.panels.post('kontoret.world', next)
    }
    for (const e of events) orca.panels.post('kontoret.event', e)
    updateStatusBar(next)
    return next
  }

  function refresh(): Promise<World> {
    running ??= refreshOnce().finally(() => (running = null))
    return running
  }

  /**
   * Runs a refresh in `ms` unless one is already due sooner, so a burst of events cannot starve it,
   * and never sooner than MIN_GAP_MS after the last one: busy agents fire a tool event per call.
   */
  function schedule(ms: number): void {
    const due = Math.max(Date.now() + ms, lastRefreshAt + MIN_GAP_MS)
    if (timer && dueAt <= due) return
    if (timer) clearTimeout(timer)
    dueAt = due
    timer = setTimeout(() => {
      timer = null
      refresh()
        .catch((e) => orca.log(`Opdatering fejlede: ${e?.stack ?? e}`))
        .finally(() => {
          const busy = world?.agents.some((a) => a.state === 'working' || a.state === 'blocked' || a.helpers.length > 0)
          schedule(busy ? BUSY_MS : IDLE_MS)
        })
    }, ms)
  }

  const find = (key: string) => world?.agents.find((a) => a.key === key)

  async function focus(key: string): Promise<ActionResult> {
    const agent = find(key)
    if (!agent) return fail('Agenten er ikke på diskoteket længere.')
    if (seen) seen[key] = Date.now()
    schedule(300)
    if (agent.terminal) {
      await orcaJson(['terminal', 'switch', '--terminal', agent.terminal])
      return ok(`Skiftede til ${agent.title}.`)
    }
    if (agent.roomId) {
      await orca.host.call('workspace.open', { workspaceId: agent.roomId })
      return ok(`Åbnede workspacet med ${agent.title}.`)
    }
    return fail('Sessionen kører uden for Orca, så den kan ikke åbnes herfra.')
  }

  /**
   * Takes the next thing in your queue: waiting agents first, then PRs. Each press moves one step
   * on, and when the queue changes it starts from the top again.
   */
  async function next(): Promise<ActionResult> {
    const items = queueOf(world ?? (await refresh()))
    const keys = items.map((i) => i.key).join('|')
    if (keys !== queueKeys) {
      queueKeys = keys
      lastNext = null
    }
    if (!items.length) return ok('Ingen venter på dig lige nu.')
    const item = items[(items.findIndex((i) => i.key === lastNext) + 1) % items.length]
    lastNext = item.key
    if (item.agent) return focus(item.agent.key)
    if (item.gate) return focus(item.coordinatorKey)
    await openDevOps(item.task.url)
    return ok(`${TASK_LABEL[item.task.kind]}: !${item.task.prId} ${item.task.title}`)
  }

  /** Worktrees whose PR to look up: rooms on the floor and every other linked worktree, on a feature branch. */
  const roomRefs = (w: World): RoomRef[] => {
    const shown = new Set(w.rooms.map((r) => r.id))
    return worktrees
      .map((wt) => ({ wt, branch: (wt.branch ?? '').replace(/^refs\/heads\//, '') }))
      .filter(({ wt, branch }) => wt.path && isFeatureBranch(branch) && (!wt.isMainWorktree || shown.has(wt.worktreeId)))
      .map(({ wt, branch }) => ({ id: wt.worktreeId, path: wt.path!, branch }))
  }

  /** Git status of the rooms on the floor, every 30 seconds; git never touches the network here. */
  async function pollGit(): Promise<void> {
    try {
      const current = world ?? (await refresh())
      const next: Record<string, RoomGit> = {}
      // The ops room and bots are plain folders, not git checkouts.
      for (const path of new Set(current.rooms.filter((r) => !r.ops && !r.bot).map((r) => r.path).filter((p): p is string => !!p))) {
        const status = await gitStatus(path)
        if (status) next[path] = status
      }
      if (JSON.stringify(next) !== JSON.stringify(git)) {
        git = next
        schedule(0)
      }
    } catch (e) {
      orca.log(`Git-status fejlede: ${e}`)
    } finally {
      await pollOrchestration()
      gitTimer = setTimeout(() => void pollGit(), GIT_MS)
    }
  }

  /** Live orchestration runs: one call when none run, plus two per run whose coordinator is on the floor. */
  async function pollOrchestration(): Promise<void> {
    try {
      const agents = (world ?? (await refresh())).agents
      const next: Orchestration[] = []
      for (const run of liveRuns(await orchestrationRuns(), agents)) {
        const [gates, workers] = await Promise.all([orchestrationGates(run.id).catch(() => []), orchestrationWorkers(run.id).catch(() => [])])
        next.push(orchestrationOf(run, gates, workers, agents))
      }
      if (JSON.stringify(next) !== JSON.stringify(orchestrations)) {
        orchestrations = next
        schedule(0)
      }
    } catch (e) {
      orca.log(`Orchestration fejlede: ${e}`)
    }
  }

  /**
   * Azure DevOps every minute: PRs of every worktree (also those with no agents, so a finished one
   * shows up for cleanup), what waits for you, and the pipelines. A run that just failed is announced.
   */
  async function pollDevOps(): Promise<void> {
    try {
      const refs = roomRefs(world ?? (await refresh()))
      const pbis = [...new Set(refs.map((r) => pbiOf(r.branch, config.workItemDigits)).filter((n): n is number => n != null))]
      const next = await devops(refs, pbis, ado)
      const runs = next.pipelines.flatMap((lane) => lane.runs.map((run) => ({ lane: lane.name, run })))
      if (runStatus) {
        const failed = new Set(newFailures(runStatus, runs.map((r) => r.run), Date.now()).map((r) => r.id))
        for (const { lane, run } of runs) if (failed.has(run.id)) orca.panels.post('kontoret.event', { type: 'pipelineFailed', lane, run: `${run.name} · ${run.stage}` })
      }
      runStatus = new Map(runs.map(({ run }) => [run.id, run.status]))
      ado = next
      schedule(0)
    } catch (e) {
      orca.log(`Azure DevOps fejlede: ${e}`)
    } finally {
      devopsTimer = setTimeout(() => void pollDevOps(), DEVOPS_MS)
    }
  }

  async function standup(): Promise<ActionResult> {
    const current = world ?? (await refresh())
    const text = standupText(history, current, Date.now())
    await copyToClipboard(text)
    return ok(text)
  }

  async function fullscreen(): Promise<ActionResult> {
    if (!existsSync(KONTOR_FILE)) await fs.writeFile(KONTOR_FILE, '{\n  "kontor": 1\n}\n')
    await orcaJson(['plugin', 'open', PLUGIN_KEY, '--editor', KONTOR_FILE])
    return ok('Orca Agent Tycoon er åbnet som fane.')
  }

  async function togglePrivacy(): Promise<ActionResult> {
    await orca.settings.set('privacy', !settings.privacy)
    return ok(settings.privacy ? 'Privat-tilstand er slået fra.' : 'Privat-tilstand er slået til.')
  }

  /** Wraps a handler so a failure reaches the panel as a message instead of an error. */
  const safe =
    <I>(fn: (input: I) => Promise<ActionResult>) =>
    async (input: I): Promise<ActionResult> => {
      try {
        return await fn(input)
      } catch (e) {
        return fail(`Det lykkedes ikke: ${String((e as Error)?.message ?? e).slice(0, 200)}`)
      }
    }

  orca.panels.handle('kontoret.world', () => world ?? refresh())
  orca.panels.handle('kontoret.history', async ({ day: wanted }) => {
    if (!wanted || wanted === day) return history
    return asRecord<DayHistory>(await orca.storage.get(`history:${wanted}`), { day: wanted, entries: [], meta: {} })
  })
  orca.panels.handle('kontoret.focus', safe(({ key }: { key: string }) => focus(key)))
  orca.panels.handle(
    'kontoret.openRoom',
    safe(async ({ roomId }: { roomId: string }) => {
      await orca.host.call('workspace.open', { workspaceId: roomId })
      return ok('Workspacet er åbnet.')
    })
  )
  orca.panels.handle(
    'kontoret.copyResume',
    safe(async ({ key }: { key: string }) => {
      const agent = find(key)
      const session = sessions.find((s) => s.sessionId === agent?.sessionId)
      if (!session) return fail('Orca Agent Tycoon kender ikke sessionens id.')
      await copyToClipboard(`cd '${session.cwd.replace(/'/g, `'\\''`)}' && claude --resume ${session.sessionId}`)
      return ok('Kommandoen er kopieret.')
    })
  )
  orca.panels.handle(
    'kontoret.sendHome',
    safe(async ({ key }: { key: string }) => {
      const agent = find(key)
      if (!agent) return fail('Agenten er ikke på diskoteket længere.')
      if (agent.outside) return fail('Orca Agent Tycoon lukker ikke sessioner uden for Orca.')
      const close = !!agent.terminal && agent.live
      if (close) await orcaJson(['terminal', 'close', '--terminal', agent.terminal!])
      else hidden[key] = Date.now() // a chat or an ended session: nothing to close, so stop showing it
      counters.sentHome++
      saveSoon()
      schedule(300)
      return ok(close ? `${agent.title} er sendt hjem.` : `${agent.title} er væk fra diskoteket, til den arbejder igen.`)
    })
  )
  const roomOf = (roomId: string) => world?.rooms.find((r) => r.id === roomId)

  orca.panels.handle(
    'kontoret.hire',
    safe(async ({ roomId, prompt }: { roomId: string; prompt?: string }) => {
      const room = roomOf(roomId)
      if (!room?.path) return fail('Rummet findes ikke længere.')
      const first = (prompt ?? '').trim().slice(0, 4000)
      if (first.startsWith('-')) return fail('Den første besked må ikke starte med en bindestreg.')
      await launchClaude(room.path, first)
      schedule(1500)
      return ok('En ny Claude er på vej ind på diskoteket.')
    })
  )
  orca.panels.handle(
    'kontoret.quick',
    safe(async ({ roomId, action, key }: { roomId: string; action: QuickAction; key?: string }) => {
      // To an agent: judged on Orca's state right now, not the last refresh, so it cannot be busy.
      const current = key ? await refresh() : world
      const room = current?.rooms.find((r) => r.id === roomId)
      const prompt = room ? quickPrompt(action, room, config) : null
      if (!room?.path || !prompt) return fail('Knappen passer ikke til rummet længere.')
      if (key) {
        const agent = current?.agents.find((a) => a.key === key && a.roomId === roomId)
        if (!agent) return fail('Agenten er ikke i rummet længere.')
        if (!canTakeTask(agent)) return fail(`${agent.title} er ikke en ledig terminal lige nu. Prøv igen, når den er færdig.`)
        const { accepted } = await orca.host.call('terminal.sendText', { terminalId: agent.terminal!, text: prompt, enter: true })
        if (!accepted) return fail('Orca tog ikke imod opgaven.')
        schedule(500)
        return ok(`${agent.title} har fået opgaven: ${QUICK_LABEL[action]}.`)
      }
      await launchClaude(room.path, prompt)
      schedule(1500)
      return ok(`En ny Claude er på vej ind i ${room.label}: ${QUICK_LABEL[action]}.`)
    })
  )
  orca.panels.handle(
    'kontoret.cleanup',
    safe(async ({ roomId }: { roomId: string }) => {
      const room = roomOf(roomId)
      if (!room?.path) return fail('Rummet findes ikke længere.')
      if (room.main) return fail('Det er repoets egen mappe, ikke et worktree, så den bliver.')
      if (!room.finished) return fail("Rummet er ikke færdigt: PR'en er ikke merget, og PBI'en er ikke Done.")
      const busy = world!.agents.filter((a) => a.roomId === roomId && a.state !== 'done').length
      if (busy) return fail(`${busy} agenter arbejder eller venter stadig i rummet.`)
      // Checked again now, not from the last poll: nothing uncommitted or unpushed may be lost.
      const status = await gitStatus(room.path)
      if (!status || status.unpushed == null) return fail('Orca Agent Tycoon kunne ikke læse rummets git-status, så den rydder ikke op.')
      if (status.changed) return fail(`${status.changed} filer er ikke committet. Ryd dem op først.`)
      if (status.unpushed) return fail(`${status.unpushed} commits findes ikke på origin. Push eller slet dem først.`)
      await orcaJson(['worktree', 'rm', '--worktree', `path:${room.path}`, '--delete-branch'], 110_000)
      delete git[room.path]
      schedule(500)
      return ok(`${room.label} er ryddet op. Orca sletter kun branchen, hvis den kan se, at den er merget.`)
    })
  )
  orca.panels.handle(
    'kontoret.newRoom',
    safe(async ({ repoId, name, base, prompt }: NewRoomInput) => {
      const repo = repos.find((r) => r.id === repoId)
      if (!repo) return fail('Vælg et repo, som Orca kender.')
      const room = name.trim()
      if (!validRoomName(room)) return fail('Navnet må kun indeholde bogstaver, tal, punktum, bindestreg og understreg.')
      const start = base.trim()
      if (!validBase(start)) return fail('Startpunktet skal være en branch, fx origin/master.')
      const first = prompt.trim().slice(0, 4000)
      if (first.startsWith('-')) return fail('Den første besked må ikke starte med en bindestreg.')
      // Orca makes the worktree, runs the repo's setup hook (node_modules, .env.local) and starts Claude.
      const args = ['worktree', 'create', '--repo', `id:${repo.id}`, '--name', room, '--agent', 'claude', '--activate']
      if (start) args.push('--base-branch', start)
      if (first) args.push('--prompt', first)
      await orcaJson(args, 110_000) // under the panel's 120 s request limit
      schedule(1500)
      return ok(`Rummet ${room} er oprettet i ${repo.name}, og Claude er på vej ind.`)
    })
  )
  orca.panels.handle(
    'kontoret.saveConfig',
    safe(async (input: KontorConfig) => {
      const next = parseConfig(input) // the form is a trust boundary like the file
      await fs.writeFile(CONFIG_FILE, `${JSON.stringify(next, null, 2)}\n`)
      setup = false
      useConfig(next)
      ado = { prs: {}, tasks: [], pipelines: [], pbiStates: {}, problem: null }
      runStatus = null
      if (devopsTimer) clearTimeout(devopsTimer)
      devopsTimer = setTimeout(() => void pollDevOps(), 500)
      schedule(0)
      return ok('Opsætningen er gemt i orca-agent-tycoon.config.json.')
    })
  )
  orca.panels.handle('kontoret.standup', safe(() => standup()))
  orca.panels.handle('kontoret.fullscreen', safe(() => fullscreen()))
  orca.panels.handle('kontoret.next', safe(() => next()))
  orca.panels.handle('kontoret.backlog', ({ sprint, refresh }) => backlog(sprint, refresh === true))

  const message = (fn: () => Promise<ActionResult>) => async () => (await safe(fn)(undefined)).message
  orca.commands.register('kontoret.next', message(next))
  orca.commands.register('kontoret.fullscreen', message(fullscreen))
  orca.commands.register('kontoret.privacy', message(togglePrivacy))
  orca.commands.register('kontoret.standup', async () => {
    const result = await safe(standup)(undefined)
    return result.ok ? 'Dagens standup er kopieret.' : result.message
  })

  orca.events.on('agent.status.changed', () => schedule(250))
  orca.events.on('workspace.changed', () => schedule(250))
  orca.events.on('workspace.created', () => schedule(500))
  orca.events.on('workspace.removed', () => schedule(500))
  // Observe only: never awaited, so it adds nothing to the agent's tool call.
  orca.hooks.on('agent.tool.after', () => {
    schedule(500)
  })
  orca.settings.onDidChange(() => void loadSettings().then(() => schedule(0)))

  schedule(0)
  // After the first world, so the polls know the rooms.
  gitTimer = setTimeout(() => void pollGit(), 1_000)
  devopsTimer = setTimeout(() => void pollDevOps(), 2_000)
}

export async function deactivate(): Promise<void> {
  for (const t of [timer, gitTimer, devopsTimer]) if (t) clearTimeout(t)
  timer = gitTimer = devopsTimer = null
  await flush?.()
}
