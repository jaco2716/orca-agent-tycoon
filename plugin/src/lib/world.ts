// Merges what Orca and Claude Code report into the World the panel draws. Pure: the worker does
// the reading, this decides who sits where.
import type { Agent, AgentState, Effort, Helper, Orchestration, Outcome, PipelineLane, PrTask, RepoInfo, Robot, Room, RoomGit, RoomPr, World } from '../protocol.ts'
import type { KontorConfig } from './config.ts'
import { contextWindow, type TranscriptState } from './transcript.ts'
import { levelFor, pbiOf, roomLabel, short } from './text.ts'

/** An agent row from `orca worktree ps --json`. */
export interface PsAgent {
  paneKey: string
  parentPaneKey?: string | null
  state?: string
  agentType?: string | null
  prompt?: string | null
  taskTitle?: string | null
  displayName?: string | null
  conversationName?: string | null
  lastAssistantMessage?: string | null
  toolName?: string | null
  toolInput?: unknown
  interrupted?: boolean
  mainAgent?: { state?: string; outcome?: string; stateStartedAt?: number } | null
  stateStartedAt?: number
  updatedAt?: number
  hasLivePty?: boolean
  structuredHostOwned?: boolean
}

/** A worktree row from `orca worktree ps --json`. */
export interface PsWorktree {
  worktreeId: string
  repo?: string
  branch?: string
  displayName?: string
  path?: string
  isActive?: boolean
  /** The repo's own checkout rather than a linked worktree. */
  isMainWorktree?: boolean
  lastActivityAt?: number
  linkedPR?: unknown
  agents?: PsAgent[]
}

/** A row from `orca terminal list --json`. */
export interface TerminalInfo {
  handle: string
  tabId?: string
  leafId?: string
}

/** A live Claude Code process from ~/.claude/sessions, with what the plugin read about it. */
export interface SessionInfo {
  pid: number
  sessionId: string
  cwd: string
  name: string | null
  status: string | null
  entrypoint: string | null
  updatedAt: number | null
  /** From the process environment Orca sets: ORCA_AGENT_PANE, ORCA_TERMINAL_HANDLE, ORCA_WORKSPACE_ID. */
  pane: string | null
  handle: string | null
  workspaceId: string | null
  transcript: TranscriptState | null
  helpers: Helper[]
}

export interface WorldInput {
  now: number
  worktrees: PsWorktree[]
  terminals: TerminalInfo[]
  sessions: SessionInfo[]
  robots: Robot[]
  repos: RepoInfo[]
  /** Lifetime tool calls per session id. */
  toolTotals: Record<string, number>
  /** Agents sent home, with when: they stay away until they are active again after that. */
  hidden: ReadonlyMap<string, number>
  settings: World['settings']
  stats: World['stats']
  achievements: World['achievements']
  problem: string | null
  /** From Azure DevOps: PRs per room id and PBI states per PBI id. */
  prs: Record<string, RoomPr>
  pbiStates: Record<string, string>
  prTasks: PrTask[]
  pipelines: PipelineLane[]
  adoProblem: string | null
  /** Per worktree path. */
  git: Record<string, RoomGit>
  /** Per PBI id. */
  effort: Record<string, Effort>
  /** The ops room's folder: always on the floor, first. */
  opsPath: string | null
  config: KontorConfig
  /** No config file yet. */
  setup: boolean
  /** Orca bots by folder path: their id from bot.json. */
  bots: Record<string, string>
  orchestrations: Orchestration[]
}

/** How long an agent whose terminal is gone stays in the office. */
const STALE_MS = 2 * 60 * 60 * 1000
/** How long Claude Code must have said idle before it outweighs Orca's "working". */
const IDLE_TRUST_MS = 5_000
const STATES: readonly AgentState[] = ['working', 'blocked', 'waiting', 'done']
const OUTCOMES: readonly Outcome[] = ['success', 'failure', 'cancellation', 'superseded', 'interruption', 'unconfirmed']

function stateOf(value: unknown): AgentState {
  return STATES.includes(value as AgentState) ? (value as AgentState) : 'done'
}

function outcomeOf(agent: PsAgent): Outcome | null {
  const outcome = agent.mainAgent?.outcome
  if (OUTCOMES.includes(outcome as Outcome)) return outcome as Outcome
  return agent.interrupted ? 'interruption' : null
}

function prUrlOf(linked: unknown): string | null {
  if (!linked || typeof linked !== 'object') return null
  const url = (linked as Record<string, unknown>).url
  return typeof url === 'string' && /^https:\/\//.test(url) ? url : null
}

/** Sent home and not active since. A chat cannot be closed from outside, so writing in it again brings it back. */
function wasSentHome(hidden: ReadonlyMap<string, number>, key: string, lastActive: number): boolean {
  const at = hidden.get(key)
  return at != null && lastActive <= at
}

function sessionFields(session: SessionInfo | undefined, totals: Record<string, number>) {
  const t = session?.transcript ?? null
  return {
    sessionId: session?.sessionId ?? null,
    pid: session?.pid ?? null,
    context: t?.used ? { used: t.used, window: contextWindow(t.used) } : null,
    compactedAt: t?.compactedAt ?? null,
    helpers: session?.helpers ?? [],
    toolCallsToday: t?.toolCalls ?? 0,
    level: levelFor(session ? (totals[session.sessionId] ?? 0) : 0),
    recent: (t?.recent ?? []).map((e) => ({ ...e }))
  }
}

/**
 * Pairs Orca agents with the Claude sessions behind them: by the pane in the process environment,
 * then chats by folder and title, and last a chat Orca hosts when exactly one session is left in
 * its folder. An old finished chat in the same folder must never take the live chat's session.
 */
function pairSessions(rows: readonly { row: PsAgent; path?: string }[], sessions: readonly SessionInfo[]): Map<PsAgent, SessionInfo> {
  const paired = new Map<PsAgent, SessionInfo>()
  const free = new Set(sessions)
  const claim = (row: PsAgent, pick: (s: SessionInfo) => boolean) => {
    if (paired.has(row)) return
    const found = [...free].find(pick)
    if (found) {
      paired.set(row, found)
      free.delete(found)
    }
  }
  const isChat = (s: SessionInfo, path?: string) => !s.pane && s.entrypoint === 'orca' && s.cwd === path
  for (const { row } of rows) claim(row, (s) => s.pane === row.paneKey)
  for (const { row, path } of rows) claim(row, (s) => isChat(s, path) && !!s.transcript?.title && s.transcript.title === row.conversationName)
  for (const { row, path } of rows) {
    if (row.structuredHostOwned !== true) continue
    const chats = [...free].filter((s) => isChat(s, path))
    if (chats.length === 1) claim(row, (s) => s === chats[0])
  }
  return paired
}

export function buildWorld(input: WorldInput): World {
  const { now } = input
  const handleByPane = new Map(input.terminals.filter((t) => t.tabId && t.leafId).map((t) => [`${t.tabId}:${t.leafId}`, t.handle]))
  const rows = input.worktrees.flatMap((wt) => (wt.agents ?? []).map((row) => ({ row, wt, path: wt.path })))
  const paired = pairSessions(rows, input.sessions)
  const taken = new Set(paired.values())
  const free = input.sessions.filter((s) => !taken.has(s))
  const agents: Agent[] = []
  const roomIds = new Set<string>()

  for (const { row, wt } of rows) {
    const session = paired.get(row)
    const updatedAt = row.updatedAt ?? row.stateStartedAt ?? now
    const live = row.hasLivePty === true || (row.structuredHostOwned === true && session != null)
    const active = Math.max(updatedAt, row.stateStartedAt ?? 0, row.mainAgent?.stateStartedAt ?? 0)
    if (wasSentHome(input.hidden, row.paneKey, active) || (!live && now - updatedAt > STALE_MS)) continue
    const t = session?.transcript
    const reported = stateOf(row.mainAgent?.state ?? row.state)
    // Esc on a question or a permission prompt: Orca counts the rejected tool as activity and keeps saying
    // working, while Claude Code itself says idle. Trust Claude once it has been idle for a moment.
    const stopped = reported === 'working' && session?.status === 'idle' && now - (session.updatedAt ?? now) > IDLE_TRUST_MS
    agents.push({
      key: row.paneKey,
      roomId: wt.worktreeId,
      kind: row.agentType ?? 'claude',
      title: short(row.conversationName ?? row.taskTitle ?? row.displayName ?? t?.title ?? session?.name, 80) ?? 'Agent',
      state: stopped ? 'done' : reported,
      outcome: stopped ? 'interruption' : outcomeOf(row),
      since: stopped ? session.updatedAt! : (row.mainAgent?.stateStartedAt ?? row.stateStartedAt ?? updatedAt),
      updatedAt,
      tool: row.toolName ?? t?.lastTool ?? null,
      toolInput: short(row.toolInput, 160) ?? t?.lastToolInput ?? null,
      prompt: short(row.prompt, 200) ?? t?.lastPrompt ?? null,
      lastMessage: short(row.lastAssistantMessage, 240),
      terminal: handleByPane.get(row.paneKey) ?? session?.handle ?? null,
      live,
      outside: false,
      unseen: false,
      parentKey: row.parentPaneKey ?? null,
      ...sessionFields(session, input.toolTotals)
    })
    roomIds.add(wt.worktreeId)
  }

  // Claude sessions Orca did not list: in an Orca terminal (by its environment) or outside Orca.
  // An Orca chat always has its own row above, so an unpaired chat session is never added twice.
  for (const session of free) {
    const key = session.pane ?? `pid:${session.pid}`
    const active = Math.max(session.updatedAt ?? 0, session.transcript?.lastAt ?? 0)
    if (wasSentHome(input.hidden, key, active) || session.entrypoint === 'orca') continue
    const inOrca = session.workspaceId != null && input.worktrees.some((w) => w.worktreeId === session.workspaceId)
    const t = session.transcript
    const since = session.updatedAt ?? t?.lastAt ?? now
    agents.push({
      key,
      roomId: inOrca ? session.workspaceId : null,
      kind: 'claude',
      title: short(t?.title ?? session.name, 80) ?? 'Claude',
      state: session.status === 'busy' ? 'working' : 'done',
      outcome: null,
      since,
      updatedAt: since,
      tool: t?.lastTool ?? null,
      toolInput: t?.lastToolInput ?? null,
      prompt: t?.lastPrompt ?? null,
      lastMessage: null,
      terminal: session.handle,
      live: true,
      outside: !inOrca,
      unseen: false,
      parentKey: null,
      ...sessionFields(session, input.toolTotals)
    })
    if (inOrca && session.workspaceId) roomIds.add(session.workspaceId)
  }

  // A finished worktree stays on the office floor after its agents left, so it can be cleaned up.
  const rooms: Room[] = input.worktrees
    .map((w): Room => {
      const branch = (w.branch ?? '').replace(/^refs\/heads\//, '')
      const pbi = pbiOf(branch, input.config.workItemDigits)
      const pr = input.prs[w.worktreeId] ?? null
      const pbiState = pbi != null ? (input.pbiStates[pbi] ?? null) : null
      const main = w.isMainWorktree ?? (!!w.path && input.repos.some((r) => r.path === w.path))
      const ops = !!w.path && w.path === input.opsPath
      return {
        id: w.worktreeId,
        repo: w.repo ?? (w.path ?? '').split('/').pop() ?? 'repo',
        branch,
        label: ops ? 'ærinder uden PBI' : roomLabel(branch, w.displayName ?? null, input.config.workItemDigits),
        pbi,
        prUrl: pr?.url ?? prUrlOf(w.linkedPR),
        focused: w.isActive === true,
        lastActivityAt: w.lastActivityAt ?? 0,
        path: w.path ?? null,
        main,
        ops,
        bot: (w.path && input.bots[w.path]) || null,
        pr,
        git: w.path ? (input.git[w.path] ?? null) : null,
        pbiState,
        finished: !main && (pr?.status === 'completed' || pbiState === 'Done'),
        effort: pbi != null ? (input.effort[pbi] ?? null) : null
      }
    })
    .filter((r) => roomIds.has(r.id) || r.focused || r.finished || r.ops || r.bot)
    .sort((a, b) => Number(b.ops) - Number(a.ops) || a.repo.localeCompare(b.repo) || a.label.localeCompare(b.label))

  const best = agents.reduce<Agent | null>((top, a) => (a.toolCallsToday > (top?.toolCallsToday ?? 0) ? a : top), null)
  return {
    at: now,
    rooms,
    agents,
    robots: input.robots,
    repos: input.repos,
    settings: input.settings,
    stats: input.stats,
    achievements: input.achievements,
    employeeOfDay: best?.key ?? null,
    problem: input.problem,
    prTasks: input.prTasks,
    pipelines: input.pipelines,
    effort: input.effort,
    adoProblem: input.adoProblem,
    orchestrations: input.orchestrations,
    config: input.config,
    setup: input.setup
  }
}

/**
 * Your turn: a finished agent whose workspace you have not had open since it finished. Marks the
 * agents in the open workspace as seen first (`seen`: agent key -> when), then sets `unseen`.
 * Sessions outside Orca cannot be opened from here, and ghosts and ended sessions are past caring.
 */
export function applySeen(world: World, seen: Record<string, number>, now: number): void {
  const open = new Set(world.rooms.filter((r) => r.focused).map((r) => r.id))
  // A bot's runs report where its automation says; they are not your turn.
  const bots = new Set(world.rooms.filter((r) => r.bot).map((r) => r.id))
  const ghostAfter = world.settings.ghostAfterHours * 3_600_000
  for (const a of world.agents) {
    if (a.roomId && open.has(a.roomId)) seen[a.key] = now
    // You stopped it yourself (Esc), so you have seen where it is.
    const stoppedByYou = a.outcome === 'interruption' || a.outcome === 'cancellation'
    a.unseen =
      a.state === 'done' &&
      a.live &&
      !a.outside &&
      !stoppedByYou &&
      !bots.has(a.roomId ?? '') &&
      now - a.updatedAt <= ghostAfter &&
      (seen[a.key] ?? 0) < a.since
  }
}
