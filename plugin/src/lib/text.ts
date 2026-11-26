// Small pure helpers shared by the worker and the panel.

/** Collapses whitespace and cuts to `max` characters with an ellipsis. */
export function short(value: unknown, max: number): string | null {
  if (value == null) return null
  const text = (typeof value === 'string' ? value : JSON.stringify(value)).replace(/\s+/g, ' ').trim()
  if (!text) return null
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

/** Local calendar day, e.g. "2026-11-17". */
export function dayKey(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function startOfDay(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Claude Code's folder name for a project path: every non-alphanumeric character becomes "-". */
export function projectSlug(path: string): string {
  return path.replace(/[^A-Za-z0-9]/g, '-')
}

/**
 * The work item number in a branch such as "feature/156437-posthog-tracking-fixes". `minDigits` keeps
 * shorter numbers out, so a PR review branch is not read as a PBI where PR numbers are shorter.
 */
export function pbiOf(branch: string, minDigits = 4): number | null {
  const match = new RegExp(`(?:^|/)(\\d{${minDigits},9})(?:-|$)`).exec(branch.replace(/^refs\/heads\//, ''))
  return match ? Number(match[1]) : null
}

/** "156437 · posthog-tracking-fixes" for a PBI branch, otherwise the branch or workspace name. */
export function roomLabel(branch: string, displayName: string | null, minDigits = 4): string {
  const name = branch.replace(/^refs\/heads\//, '')
  const pbi = pbiOf(name, minDigits)
  if (pbi != null) {
    const rest = name.replace(new RegExp(`^.*?${pbi}-?`), '')
    return rest ? `${pbi} · ${rest}` : String(pbi)
  }
  return name || displayName || 'workspace'
}

/** Stable 32-bit hash, used to give each session the same look every time. */
export function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

const LEVEL_STEPS = [0, 25, 100, 250, 500, 1000, 2500]

/** Level 1–7 from the tool calls a session has made since the plugin first saw it. */
export function levelFor(toolCalls: number): number {
  let level = 1
  for (let i = 1; i < LEVEL_STEPS.length; i++) if (toolCalls >= LEVEL_STEPS[i]) level = i + 1
  return level
}

/** "for 12 min siden", "for 5 t siden" or "for 3 dage siden". */
export function ago(ms: number): string {
  const minutes = Math.floor(ms / 60000)
  if (minutes < 1) return 'lige nu'
  if (minutes < 60) return `for ${minutes} min siden`
  const hours = Math.floor(minutes / 60)
  return hours < 48 ? `for ${hours} t siden` : `for ${Math.floor(hours / 24)} dage siden`
}

/** "1 t 5 min", "12 min" or "under 1 min". */
export function duration(ms: number): string {
  const minutes = Math.floor(ms / 60000)
  if (minutes < 1) return 'under 1 min'
  const hours = Math.floor(minutes / 60)
  return hours ? `${hours} t ${minutes % 60} min` : `${minutes} min`
}
