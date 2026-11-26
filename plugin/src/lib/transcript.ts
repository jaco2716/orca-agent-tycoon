// Reads Claude Code transcript lines (~/.claude/projects/<slug>/<session>.jsonl) into what the
// office shows: context use, compactions, the title, the last tool, recent exchanges and today's counters.
import type { Exchange } from '../protocol.ts'
import { isPush, isTestRun } from './tools.ts'
import { short } from './text.ts'

export interface TranscriptState {
  /** Midnight of the day the "today" counters belong to. */
  dayStart: number
  /** Today's new tokens: input, cache writes and output. Cache reads are left out; they are most of the total and cost little. */
  tokens: number
  /** requestId -> tokens already counted; a request's usage repeats on each content line. */
  requests: Map<string, number>
  toolIds: Set<string>
  toolCalls: number
  byTool: Record<string, number>
  tests: number
  pushes: number
  /** Prompts the person typed today. */
  prompts: number
  used: number | null
  model: string | null
  compactedAt: number | null
  title: string | null
  lastPrompt: string | null
  lastTool: string | null
  lastToolInput: string | null
  lastAt: number | null
  /** The last three prompts with Claude's last text after each, newest last. */
  recent: Exchange[]
}

export function emptyTranscript(dayStart: number): TranscriptState {
  return {
    dayStart,
    tokens: 0,
    requests: new Map(),
    toolIds: new Set(),
    toolCalls: 0,
    byTool: {},
    tests: 0,
    pushes: 0,
    prompts: 0,
    used: null,
    model: null,
    compactedAt: null,
    title: null,
    lastPrompt: null,
    lastTool: null,
    lastToolInput: null,
    lastAt: null,
    recent: []
  }
}

/** Starts a new day: counters go back to zero, what the session looks like stays. */
export function rollDay(state: TranscriptState, dayStart: number): void {
  if (state.dayStart === dayStart) return
  state.dayStart = dayStart
  state.tokens = 0
  state.requests.clear()
  state.toolIds.clear()
  state.toolCalls = 0
  state.byTool = {}
  state.tests = 0
  state.pushes = 0
  state.prompts = 0
}

// shortcut: Claude Code does not write the context window size; 200k is the default and only the
// 1M models go beyond it. Upgrade when the transcript starts recording the window.
export function contextWindow(used: number): number {
  return used > 200_000 ? 1_000_000 : 200_000
}

type Line = Record<string, any>

function toolInputText(input: unknown): string {
  if (input && typeof input === 'object') {
    const value = input as Record<string, unknown>
    const main = value.command ?? value.file_path ?? value.pattern ?? value.url ?? value.query ?? value.description
    if (typeof main === 'string') return main
  }
  return typeof input === 'string' ? input : JSON.stringify(input ?? '')
}

/** Applies complete JSONL lines in file order. Malformed lines are skipped. */
export function applyLines(state: TranscriptState, lines: readonly string[]): void {
  for (const raw of lines) {
    if (!raw || raw[0] !== '{') continue
    let line: Line
    try {
      line = JSON.parse(raw)
    } catch {
      continue
    }
    const at = typeof line.timestamp === 'string' ? Date.parse(line.timestamp) : NaN
    if (Number.isFinite(at)) state.lastAt = at
    const today = Number.isFinite(at) && at >= state.dayStart

    switch (line.type) {
      case 'ai-title':
        if (typeof line.aiTitle === 'string') state.title = line.aiTitle
        break
      case 'custom-title':
        if (typeof line.customTitle === 'string') state.title = line.customTitle
        break
      case 'last-prompt':
        state.lastPrompt = short(line.lastPrompt, 200)
        break
      case 'system':
        if (line.subtype === 'compact_boundary' && Number.isFinite(at)) state.compactedAt = at
        break
      case 'user': {
        if (line.isCompactSummary && Number.isFinite(at)) state.compactedAt = at
        const prompt = line.isMeta || line.isCompactSummary || line.isSidechain ? null : promptOf(line.message?.content)
        if (prompt) state.recent = [...state.recent, { prompt, answer: null, at: Number.isFinite(at) ? at : 0 }].slice(-3)
        if (prompt && today) state.prompts++
        break
      }
      case 'assistant':
        applyAssistant(state, line, today)
        break
    }
  }
}

function applyAssistant(state: TranscriptState, line: Line, today: boolean): void {
  const message = line.message ?? {}
  const usage = message.usage
  if (usage && !line.isSidechain) {
    const context =
      (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0)
    if (context > 0) state.used = context
    if (typeof message.model === 'string') state.model = message.model
    if (today && typeof line.requestId === 'string') {
      const total = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.output_tokens ?? 0)
      const counted = state.requests.get(line.requestId) ?? 0
      if (total > counted) {
        state.tokens += total - counted
        state.requests.set(line.requestId, total)
      }
    }
  }
  if (line.isSidechain || !Array.isArray(message.content)) return
  const last = state.recent.at(-1)
  for (const block of message.content) {
    if (last && block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) last.answer = short(block.text, 500)
  }
  for (const block of message.content) {
    if (block?.type !== 'tool_use' || typeof block.name !== 'string') continue
    const input = toolInputText(block.input)
    state.lastTool = block.name
    state.lastToolInput = short(input, 160)
    if (!today || typeof block.id !== 'string' || state.toolIds.has(block.id)) continue
    state.toolIds.add(block.id)
    state.toolCalls++
    state.byTool[block.name] = (state.byTool[block.name] ?? 0) + 1
    if (isTestRun(block.name, input)) state.tests++
    if (isPush(block.name, input)) state.pushes++
  }
}

/**
 * What a person typed, from a user message: plain text, or "/command args" for a slash command.
 * Tool results, interruptions and text Claude Code wraps in tags (reminders, command output) are not prompts.
 */
export function promptOf(content: unknown): string | null {
  let text: string
  if (typeof content === 'string') text = content
  else if (Array.isArray(content) && !content.some((b) => b?.type === 'tool_result'))
    text = content.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n')
  else return null
  text = text.trim()
  const command = /<command-name>\s*(\/?[^<\s]+)\s*<\/command-name>/.exec(text)
  if (command) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim()
    text = `${command[1].startsWith('/') ? '' : '/'}${command[1]}${args ? ` ${args}` : ''}`
  } else if (!text || text.startsWith('<') || text.startsWith('[Request interrupted')) return null
  return short(text, 300)
}

/** Splits a chunk into complete lines, carrying a trailing partial line to the next chunk. */
export function splitLines(chunk: string, carry: string): { lines: string[]; carry: string } {
  const text = carry + chunk
  const end = text.lastIndexOf('\n')
  if (end < 0) return { lines: [], carry: text }
  return { lines: text.slice(0, end).split('\n'), carry: text.slice(end + 1) }
}

/** The tool a subagent used last, from the tail of its own transcript. */
export function lastToolOf(lines: readonly string[]): string | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const raw = lines[i]
    if (!raw.includes('"tool_use"')) continue
    try {
      const content = JSON.parse(raw).message?.content
      if (!Array.isArray(content)) continue
      for (let j = content.length - 1; j >= 0; j--) {
        if (content[j]?.type === 'tool_use' && typeof content[j].name === 'string') return content[j].name
      }
    } catch {
      // a partial first line of the tail
    }
  }
  return null
}
