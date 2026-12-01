// Everything the worker reads from the machine: the orca CLI, ~/.claude and the process table.
import { execFile } from 'node:child_process'
import { existsSync, promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import type { Helper, RepoInfo, Robot, RoomGit } from '../protocol.ts'
import { projectSlug, short, startOfDay } from '../lib/text.ts'
import { applyLines, emptyTranscript, lastToolOf, rollDay, splitLines, type TranscriptState } from '../lib/transcript.ts'

export const CLAUDE_DIR = join(homedir(), '.claude')

export const ORCA_BIN =
  [process.env.ORCA_CLI_BIN_DIR && join(process.env.ORCA_CLI_BIN_DIR, 'orca'), '/Applications/Orca.app/Contents/Resources/bin/orca'].find(
    (p): p is string => !!p && existsSync(p)
  ) ?? 'orca'

/** Runs a program and resolves its stdout. `lenient` keeps stdout when the exit code is not 0. */
export function run(cmd: string, args: string[], options: { input?: string; lenient?: boolean; timeoutMs?: number } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(cmd, args, { timeout: options.timeoutMs ?? 10_000, maxBuffer: 32 * 1024 * 1024 }, (err, stdout) => {
      if (err && !(options.lenient && stdout)) reject(err)
      else resolve(String(stdout))
    })
    if (options.input != null) child.stdin?.end(options.input)
  })
}

/** Runs `orca <args> --json` and answers its `result`; a refusal throws with Orca's own message. */
export async function orcaJson<T>(args: string[], timeoutMs = 15_000): Promise<T> {
  // lenient: Orca exits non-zero on a refusal but still prints the JSON that explains it.
  const parsed = JSON.parse(await run(ORCA_BIN, [...args, '--json'], { timeoutMs, lenient: true }))
  if (parsed?.ok === false) throw new Error(parsed.error?.message ?? `orca ${args.join(' ')} fejlede`)
  return parsed.result as T
}

/** The git repos Orca knows, for the "Nyt rum" card. */
export async function repoList(): Promise<RepoInfo[]> {
  const result = await orcaJson<{ repos?: Record<string, unknown>[] }>(['repo', 'list'])
  return (result.repos ?? [])
    .filter((r) => r.kind === 'git' && typeof r.id === 'string' && typeof r.path === 'string')
    .map((r) => ({ id: String(r.id), name: String(r.displayName ?? r.path), path: String(r.path) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Makes the ops room's folder and adds it to Orca as a folder workspace, once. Answers whether it is
 * there, so a failure leaves the office without an ops room rather than broken.
 */
export async function ensureOpsFolder(path: string): Promise<boolean> {
  const result = await orcaJson<{ repos?: Record<string, unknown>[] }>(['repo', 'list'])
  if ((result.repos ?? []).some((r) => r.path === path)) return true
  await fs.mkdir(path, { recursive: true })
  await orcaJson(['repo', 'add', '--path', path, '--kind', 'folder'])
  return true
}

type Raw = Record<string, unknown>

/** Orca orchestration runs, and per run its gates and workers; see lib/orchestration.ts. */
export async function orchestrationRuns(): Promise<Raw[]> {
  return (await orcaJson<{ runs?: Raw[] }>(['orchestration', 'run-list', '--full'])).runs ?? []
}
export async function orchestrationGates(runId: string): Promise<Raw[]> {
  return (await orcaJson<{ gates?: Raw[] }>(['orchestration', 'gate-list', '--run', runId, '--full'])).gates ?? []
}
export async function orchestrationWorkers(runId: string): Promise<Raw[]> {
  return (await orcaJson<{ workers?: Raw[] }>(['orchestration', 'worker-list', '--run', runId, '--full'])).workers ?? []
}

export function copyToClipboard(text: string): Promise<string> {
  return run('/usr/bin/pbcopy', [], { input: text })
}

/**
 * Starts a Claude in a workspace the way a new agent tab does: as a chat or a terminal per the
 * person's own Orca setting. Plugins cannot type into an existing chat, so this is how the office
 * gives a room work.
 */
export async function launchClaude(path: string, prompt: string): Promise<void> {
  await orcaJson(['agent', 'launch', '--agent', 'claude', '--worktree', `path:${path}`, ...(prompt ? ['--prompt', prompt] : [])], 60_000)
}

/** Opens an Azure DevOps link in the browser, for "Næste" from the command palette or status bar. */
export async function openDevOps(url: string): Promise<void> {
  if (!/^https:\/\/dev\.azure\.com\//.test(url)) throw new Error('Orca Agent Tycoon åbner kun links til Azure DevOps.')
  await run('/usr/bin/open', [url])
}

/**
 * A checkout's state without touching the network: files not committed, commits no remote has,
 * and commits on origin's default branch it lacks (as of the last fetch).
 */
export async function gitStatus(path: string): Promise<RoomGit | null> {
  const git = (args: string[]) => run('/usr/bin/git', ['-C', path, ...args], { timeoutMs: 15_000 }).then((s) => s.trim())
  const status = await git(['status', '--porcelain']).catch(() => null)
  if (status == null) return null
  const unpushed = Number(await git(['rev-list', '--count', 'HEAD', '--not', '--remotes']).catch(() => 'NaN'))
  const base = (await git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']).catch(() => '')) || 'origin/master'
  const behind = Number(await git(['rev-list', '--count', `HEAD..${base}`]).catch(() => 'NaN'))
  return {
    changed: status ? status.split('\n').length : 0,
    unpushed: Number.isFinite(unpushed) ? unpushed : null,
    behind: Number.isFinite(behind) ? behind : null,
    base: Number.isFinite(behind) ? base : null
  }
}

export interface RawSession {
  pid: number
  sessionId: string
  cwd: string
  name?: string
  status?: string
  entrypoint?: string
  updatedAt?: number
  statusUpdatedAt?: number
}

/** Claude Code's own registry of running sessions, without processes that have exited. */
export async function liveSessions(): Promise<RawSession[]> {
  const dir = join(CLAUDE_DIR, 'sessions')
  let names: string[]
  try {
    names = await fs.readdir(dir)
  } catch {
    return []
  }
  const out: RawSession[] = []
  for (const name of names) {
    if (!/^\d+\.json$/.test(name)) continue
    try {
      const s = JSON.parse(await fs.readFile(join(dir, name), 'utf8'))
      if (typeof s.pid !== 'number' || typeof s.sessionId !== 'string' || typeof s.cwd !== 'string') continue
      process.kill(s.pid, 0) // throws when the process is gone
      out.push(s)
    } catch {
      // gone, or the file is being rewritten
    }
  }
  return out
}

export interface OrcaEnv {
  pane: string | null
  handle: string | null
  workspaceId: string | null
}

/** The ORCA_* variables Orca puts in each terminal, read from the process table. Never logs the rest. */
export async function orcaEnv(pids: number[]): Promise<Map<number, OrcaEnv>> {
  const map = new Map<number, OrcaEnv>()
  if (!pids.length) return map
  let out = ''
  try {
    out = await run('/bin/ps', ['eww', '-p', pids.join(',')], { lenient: true })
  } catch {
    return map
  }
  for (const line of out.split('\n')) {
    const pid = Number(line.trim().split(/\s+/)[0])
    if (!pids.includes(pid)) continue
    const get = (name: string) => new RegExp(`(?:^|\\s)${name}=(\\S+)`).exec(line)?.[1] ?? null
    map.set(pid, { pane: get('ORCA_AGENT_PANE'), handle: get('ORCA_TERMINAL_HANDLE'), workspaceId: get('ORCA_WORKSPACE_ID') })
  }
  return map
}

export function transcriptPath(cwd: string, sessionId: string): string {
  return join(CLAUDE_DIR, 'projects', projectSlug(cwd), `${sessionId}.jsonl`)
}

const TAIL = 2 * 1024 * 1024
const CHUNK = 8 * 1024 * 1024

/** First timestamp in the 64 KB after `pos`, or null when no whole line fits. */
async function timestampAfter(fh: fs.FileHandle, pos: number): Promise<number | null> {
  const buf = Buffer.alloc(64 * 1024)
  const { bytesRead } = await fh.read(buf, 0, buf.length, pos)
  const text = buf.subarray(0, bytesRead).toString('utf8')
  const match = /"timestamp":"([^"]+)"/.exec(text.slice(text.indexOf('\n') + 1))
  const t = match ? Date.parse(match[1]) : NaN
  return Number.isFinite(t) ? t : null
}

/** Where today starts in an append-only transcript: a binary search on timestamps. */
async function todayOffset(fh: fs.FileHandle, size: number, dayStart: number): Promise<number> {
  let lo = 0
  let hi = size
  while (hi - lo > 256 * 1024) {
    const mid = Math.floor((lo + hi) / 2)
    const t = await timestampAfter(fh, mid)
    if (t == null || t >= dayStart) hi = mid
    else lo = mid
  }
  return lo
}

/** Reads transcripts incrementally: today's part once, then only what was appended. */
export class Transcripts {
  private files = new Map<string, { state: TranscriptState; offset: number; carry: string; partial: boolean }>()

  async read(path: string, now: number): Promise<TranscriptState | null> {
    let fh: fs.FileHandle
    try {
      fh = await fs.open(path, 'r')
    } catch {
      this.files.delete(path)
      return null
    }
    try {
      const { size } = await fh.stat()
      const dayStart = startOfDay(now)
      let entry = this.files.get(path)
      if (!entry || size < entry.offset) {
        const from = Math.min(await todayOffset(fh, size, dayStart), Math.max(0, size - TAIL))
        entry = { state: emptyTranscript(dayStart), offset: from, carry: '', partial: from > 0 }
        this.files.set(path, entry)
      }
      rollDay(entry.state, dayStart)
      const decoder = new StringDecoder('utf8')
      const buf = Buffer.alloc(Math.min(CHUNK, Math.max(1, size - entry.offset)))
      while (entry.offset < size) {
        const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, size - entry.offset), entry.offset)
        if (!bytesRead) break
        entry.offset += bytesRead
        const { lines, carry } = splitLines(decoder.write(buf.subarray(0, bytesRead)), entry.carry)
        entry.carry = carry
        if (entry.partial && lines.length) {
          lines.shift() // the read started mid-line
          entry.partial = false
        }
        applyLines(entry.state, lines)
      }
      return entry.state
    } finally {
      await fh.close()
    }
  }

  /** Forgets transcripts of sessions that are no longer running. */
  keepOnly(paths: ReadonlySet<string>): void {
    for (const path of this.files.keys()) if (!paths.has(path)) this.files.delete(path)
  }
}

async function tailLines(path: string, bytes: number): Promise<string[]> {
  const fh = await fs.open(path, 'r')
  try {
    const { size } = await fh.stat()
    const buf = Buffer.alloc(Math.min(bytes, size))
    await fh.read(buf, 0, buf.length, size - buf.length)
    return buf.toString('utf8').split('\n')
  } finally {
    await fh.close()
  }
}

/** Running subagents of a session, and the ids of every subagent it started today. */
export async function helpersOf(cwd: string, sessionId: string, now: number): Promise<{ active: Helper[]; today: string[] }> {
  const dir = join(CLAUDE_DIR, 'projects', projectSlug(cwd), sessionId, 'subagents')
  const active: Helper[] = []
  const today: string[] = []
  let names: string[]
  try {
    // Workflow agents live one level down, in workflows/<run id>/.
    names = await fs.readdir(dir, { recursive: true })
  } catch {
    return { active, today }
  }
  const found: { id: string; base: string; meta: Record<string, unknown>; startedAt: number; hasLog: boolean; lastWrite: number }[] = []
  for (const name of names) {
    if (!name.endsWith('.meta.json')) continue
    const base = join(dir, name.slice(0, -'.meta.json'.length))
    try {
      const meta = JSON.parse(await fs.readFile(`${base}.meta.json`, 'utf8'))
      const metaStat = await fs.stat(`${base}.meta.json`)
      const log = await fs.stat(`${base}.jsonl`).catch(() => null)
      const lastWrite = Math.max(metaStat.mtimeMs, log?.mtimeMs ?? 0)
      found.push({ id: basename(base), base, meta, startedAt: metaStat.birthtimeMs || metaStat.mtimeMs, hasLog: !!log, lastWrite })
    } catch {
      // being written
    }
  }
  // A subagent waiting for its own subagent writes nothing meanwhile; deepest first so grandchildren reach the top.
  for (const child of [...found].sort((a, b) => Number(b.meta.spawnDepth ?? 0) - Number(a.meta.spawnDepth ?? 0))) {
    const parent = found.find((f) => f.id === child.meta.parentAgentId)
    if (parent) parent.lastWrite = Math.max(parent.lastWrite, child.lastWrite)
  }
  const dayStart = startOfDay(now)
  for (const f of found) {
    if (f.startedAt >= dayStart) today.push(f.id)
    // A subagent that wrote nothing for 15 minutes belongs to a session that was stopped.
    if (f.meta.finished === true || now - f.lastWrite > 15 * 60_000) continue
    try {
      active.push({
        id: f.id,
        type: String(f.meta.agentType ?? 'agent'),
        description: short(f.meta.description, 120) ?? '',
        background: f.meta.requestShape === 'background',
        tool: f.hasLog ? lastToolOf(await tailLines(`${f.base}.jsonl`, 48 * 1024)) : null,
        startedAt: f.startedAt
      })
    } catch {
      // gone meanwhile
    }
  }
  return { active, today }
}

/** Orca automations, for the robots in the corner. */
export async function automations(): Promise<Robot[]> {
  const result = await orcaJson<{ automations?: Record<string, unknown>[] }>(['automations', 'list'])
  return (result.automations ?? []).map((a) => {
    const bot = a.bot as { botId?: unknown } | null | undefined
    return {
      id: String(a.id),
      name: String(a.name ?? 'Automation'),
      enabled: a.enabled === true,
      nextRunAt: typeof a.nextRunAt === 'number' ? a.nextRunAt : null,
      botId: typeof bot?.botId === 'string' ? bot.botId : null
    }
  })
}

/** Orca keeps each bot in ~/.orca/bots/<name>, with its id in bot.json. */
export const BOTS_DIR = join(homedir(), '.orca', 'bots')

/** A bot folder's id, or null when it has no readable bot.json. */
export async function botIdOf(path: string): Promise<string | null> {
  const parsed = JSON.parse(await fs.readFile(join(path, 'bot.json'), 'utf8').catch(() => 'null'))
  return typeof parsed?.id === 'string' ? parsed.id : null
}
