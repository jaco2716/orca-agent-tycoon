import type { KontorConfig } from './lib/config.ts'

// The panel <-> worker contract. The worker builds a World from Orca and ~/.claude; the panel
// draws it. Text fields are already shortened by the worker; the panel hides them in privacy mode.

export type AgentState = 'working' | 'blocked' | 'waiting' | 'done'
export type Outcome =
  | 'success'
  | 'failure'
  | 'cancellation'
  | 'superseded'
  | 'interruption'
  | 'unconfirmed'

/** The pull request of a room's branch, from Azure DevOps. */
export interface RoomPr {
  id: number
  title: string
  url: string
  status: 'active' | 'draft' | 'completed' | 'abandoned'
  /** The PR's build policies; `queued` is often an expired build. */
  ci: 'ok' | 'failed' | 'running' | 'queued' | 'none'
  /** A rejection or "waiting for author" outweighs approvals. */
  review: 'approved' | 'waiting' | 'rejected' | 'none'
  approvals: number
  /** Open comment threads written by people. */
  threads: number
  /** Open threads whose last comment is not yours. */
  unanswered: number
  mine: boolean
}

/** A room's checkout: what is not committed, not pushed, and how far it is behind the main branch. */
export interface RoomGit {
  changed: number
  /** Commits on HEAD that no remote branch has; null when git could not tell (a cleanup then refuses). */
  unpushed: number | null
  /** Commits on `base` the room does not have, as of the last `git fetch`; null when unknown. */
  behind: number | null
  base: string | null
}

/** What a PBI has cost since the plugin started counting: agent time, your time, prompts and new tokens. */
export interface Effort {
  /** Agents working. */
  ms: number
  /** Agents waiting for you: finished and not seen yet, at a permission prompt or with a question. */
  waitMs: number
  prompts: number
  /** Without cache reads, as in Statistik. */
  tokens: number
  since: number
}

/** An Orca workspace that has agents (or is focused). */
export interface Room {
  id: string
  repo: string
  branch: string
  /** "156437 · posthog-tracking-fixes", or the workspace name. */
  label: string
  pbi: number | null
  prUrl: string | null
  focused: boolean
  lastActivityAt: number
  path: string | null
  /** The repo's own checkout rather than a worktree: never cleaned up. */
  main: boolean
  /** The ops room: a folder for errands that belong to no PBI (support mails, PostHog, deploys). */
  ops: boolean
  /** The Orca bot's id when the workspace is a bot's folder (~/.orca/bots/<name>); it sits under Automatik. */
  bot: string | null
  pr: RoomPr | null
  git: RoomGit | null
  pbiState: string | null
  /** The PR is merged or the PBI is Done: the room can be cleaned up. */
  finished: boolean
  effort: Effort | null
}

/** One exchange from the transcript: what was asked and what Claude answered last. */
export interface Exchange {
  prompt: string
  answer: string | null
  at: number
}

/** A subagent working for an agent. */
export interface Helper {
  id: string
  type: string
  description: string
  background: boolean
  tool: string | null
  startedAt: number
}

export interface Agent {
  /** Orca's paneKey, or `pid:<pid>` for a Claude session outside Orca. */
  key: string
  roomId: string | null
  kind: string
  title: string
  state: AgentState
  outcome: Outcome | null
  since: number
  updatedAt: number
  tool: string | null
  toolInput: string | null
  prompt: string | null
  lastMessage: string | null
  /** Orca terminal handle; null for chats and sessions outside Orca. */
  terminal: string | null
  sessionId: string | null
  pid: number | null
  live: boolean
  outside: boolean
  /** Finished, and you have not had its workspace open since: your turn. */
  unseen: boolean
  parentKey: string | null
  context: { used: number; window: number } | null
  compactedAt: number | null
  helpers: Helper[]
  toolCallsToday: number
  level: number
  /** The last three exchanges, newest last: "Hvor kom vi til?". */
  recent: Exchange[]
}

/** Something in Azure DevOps that waits for you: red CI or comments on your PR, or a review. */
export interface PrTask {
  kind: 'ci' | 'review' | 'comments'
  prId: number
  title: string
  repo: string
  url: string
  author: string | null
  since: number
}

export interface PipelineRun {
  id: string
  name: string
  stage: string
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled'
  /** When it finished, else when it started or was queued. */
  at: number
  by: string | null
  url: string
}

/** A decision an orchestration coordinator waits for. */
export interface Gate {
  id: string
  question: string
  since: number
}

/** A live Orca orchestration run: its coordinator, its workers and the decisions it waits for. */
export interface Orchestration {
  runId: string
  objective: string
  /** Agent keys, matched by terminal handle; workers the plugin cannot see are left out. */
  coordinatorKey: string
  workerKeys: string[]
  gates: Gate[]
}

/** A conveyor belt: one build or release pipeline and its newest runs, newest first. */
export interface PipelineLane {
  id: string
  name: string
  runs: PipelineRun[]
}

/** The buttons that start a new Claude in a room with a fixed first message. */
export type QuickAction = 'createPr' | 'postPr' | 'testInSim' | 'runTests' | 'fixReview'

/** A git repo Orca knows; a new room (worktree) can be made from it. */
export interface RepoInfo {
  id: string
  name: string
  path: string
}

/** What the "Nyt rum" card sends: Orca makes the worktree and starts Claude in it. */
export interface NewRoomInput {
  repoId: string
  name: string
  base: string
  prompt: string
}

/** A sprint (team iteration) in Azure DevOps. */
export interface Sprint {
  path: string
  name: string
  start: string | null
  end: string | null
  timeFrame: 'past' | 'current' | 'future'
}

/** A PBI or Bug in a sprint. */
export interface WorkItem {
  id: number
  type: string
  title: string
  state: string
  assignee: string | null
  assigneeName: string | null
  tags: string
  url: string
}

/** The PBI list: the sprints to choose from and the work items in the chosen one. */
export interface Backlog {
  sprints: Sprint[]
  sprint: string | null
  items: WorkItem[]
  /** All states in board order, from the process. */
  states: string[]
  /** The signed-in person's e-mail, for "Mine". */
  me: string | null
  problem: string | null
}

/** An Orca automation. */
export interface Robot {
  id: string
  name: string
  enabled: boolean
  nextRunAt: number | null
  /** The Orca bot it runs as, if any: then it shows at the bot's station instead of as a robot. */
  botId: string | null
}

export interface Settings {
  privacy: boolean
  sound: boolean
  sleepAfterMinutes: number
  ghostAfterHours: number
}

export interface TodayStats {
  day: string
  toolCalls: number
  topTools: { tool: string; count: number }[]
  tests: number
  pushes: number
  subagents: number
  maxConcurrent: number
  workingMinutes: number
  blockedCount: number
  tokens: number
  sentHome: number
}

export interface Achievement {
  id: string
  title: string
  description: string
  unlockedAt: number | null
}

export interface World {
  at: number
  rooms: Room[]
  agents: Agent[]
  robots: Robot[]
  repos: RepoInfo[]
  settings: Settings
  stats: TodayStats
  achievements: Achievement[]
  employeeOfDay: string | null
  /** Set when a source failed, e.g. the orca CLI did not answer. */
  problem: string | null
  prTasks: PrTask[]
  pipelines: PipelineLane[]
  /** Per PBI id. */
  effort: Record<string, Effort>
  /** Set when Azure DevOps did not answer; PRs and pipelines are then as last seen. */
  adoProblem: string | null
  orchestrations: Orchestration[]
  /** The person's setup, and whether it is still to be made (no kontoret.config.json yet). */
  config: KontorConfig
  setup: boolean
}

/** One state change of one agent; `gone` when it left the office. */
export interface HistoryEntry {
  k: string
  s: AgentState | 'gone'
  t: number
}

export interface DayHistory {
  day: string
  entries: HistoryEntry[]
  meta: Record<string, { title: string; room: string }>
}

export interface ActionResult {
  ok: boolean
  message: string
}

/** Short-lived happenings the panel turns into sounds, toasts and animations. */
export type OfficeEvent =
  | { type: 'done'; key: string }
  | { type: 'blocked'; key: string }
  | { type: 'compacted'; key: string }
  | { type: 'achievement'; id: string; title: string }
  | { type: 'pipelineFailed'; lane: string; run: string }

declare module 'orca' {
  interface PluginRequests {
    'kontoret.world': { output: World }
    'kontoret.history': { input: { day?: string }; output: DayHistory }
    'kontoret.focus': { input: { key: string }; output: ActionResult }
    'kontoret.openRoom': { input: { roomId: string }; output: ActionResult }
    'kontoret.copyResume': { input: { key: string }; output: ActionResult }
    'kontoret.sendHome': { input: { key: string }; output: ActionResult }
    'kontoret.hire': { input: { roomId: string; prompt?: string }; output: ActionResult }
    'kontoret.newRoom': { input: NewRoomInput; output: ActionResult }
    'kontoret.backlog': { input: { sprint?: string; refresh?: boolean }; output: Backlog }
    /** With `key`, the task goes to that agent's terminal; without, a new Claude starts in the room. */
    'kontoret.quick': { input: { roomId: string; action: QuickAction; key?: string }; output: ActionResult }
    'kontoret.cleanup': { input: { roomId: string }; output: ActionResult }
    'kontoret.standup': { output: ActionResult }
    'kontoret.fullscreen': { output: ActionResult }
    'kontoret.next': { output: ActionResult }
    /** Saves the setup to kontoret.config.json and applies it. */
    'kontoret.saveConfig': { input: KontorConfig; output: ActionResult }
  }
  interface PluginPanelEvents {
    'kontoret.world': World
    'kontoret.event': OfficeEvent
  }
}
