// The day's log: state changes per agent, what they add up to, achievements and the standup text.
import type { Achievement, Agent, AgentState, DayHistory, HistoryEntry, TodayStats, World } from '../protocol.ts'
import { duration, startOfDay } from './text.ts'

export type Segment = { s: AgentState; from: number; to: number }

/** New entries for agents whose state changed, and `gone` for agents that left. */
export function diffStates(prev: ReadonlyMap<string, AgentState>, agents: readonly Agent[], now: number): HistoryEntry[] {
  const dayStart = startOfDay(now)
  const out: HistoryEntry[] = []
  const seen = new Set<string>()
  for (const a of agents) {
    seen.add(a.key)
    if (prev.get(a.key) === a.state) continue
    // A first sighting is dated to when the agent entered that state, but never before today.
    const t = prev.has(a.key) ? now : Math.min(now, Math.max(dayStart, a.since))
    out.push({ k: a.key, s: a.state, t })
  }
  for (const key of prev.keys()) if (!seen.has(key)) out.push({ k: key, s: 'gone', t: now })
  return out
}

/** Each agent's states as time ranges, ending at `until` for its current state. */
export function segmentsByKey(entries: readonly HistoryEntry[], until: number): Record<string, Segment[]> {
  const out: Record<string, Segment[]> = {}
  const open = new Map<string, { s: AgentState; from: number }>()
  const close = (k: string, t: number) => {
    const cur = open.get(k)
    if (cur && t > cur.from) (out[k] ??= []).push({ s: cur.s, from: cur.from, to: t })
    open.delete(k)
  }
  for (const e of [...entries].sort((a, b) => a.t - b.t)) {
    close(e.k, e.t)
    if (e.s !== 'gone') open.set(e.k, { s: e.s, from: e.t })
  }
  for (const k of [...open.keys()]) close(k, until)
  return out
}

/** Minutes any agent spent working; overlapping agents count once each. */
export function workingMinutes(entries: readonly HistoryEntry[], until: number): number {
  let ms = 0
  for (const segs of Object.values(segmentsByKey(entries, until))) {
    for (const seg of segs) if (seg.s === 'working') ms += seg.to - seg.from
  }
  return Math.round(ms / 60000)
}

/** The most agents working at the same moment. */
export function maxConcurrent(entries: readonly HistoryEntry[], until: number): number {
  const edges: [number, number][] = []
  for (const segs of Object.values(segmentsByKey(entries, until))) {
    for (const seg of segs) if (seg.s === 'working') edges.push([seg.from, 1], [seg.to, -1])
  }
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let cur = 0
  let max = 0
  for (const [, d] of edges) max = Math.max(max, (cur += d))
  return max
}

/** The longest stretch with someone working and nobody waiting for permission, in minutes. */
export function longestCalm(entries: readonly HistoryEntry[], until: number): number {
  const points = new Set<number>([until])
  const segs = Object.values(segmentsByKey(entries, until)).flat()
  for (const s of segs) points.add(s.from).add(s.to)
  const times = [...points].sort((a, b) => a - b)
  let best = 0
  let start: number | null = null
  for (let i = 0; i < times.length - 1; i++) {
    const t = times[i]
    const busy = segs.some((s) => s.s === 'working' && s.from <= t && s.to > t)
    const blocked = segs.some((s) => s.s === 'blocked' && s.from <= t && s.to > t)
    if (busy && !blocked) {
      start ??= t
      best = Math.max(best, times[i + 1] - start)
    } else start = null
  }
  return Math.round(best / 60000)
}

export function blockedCount(entries: readonly HistoryEntry[]): number {
  return entries.filter((e) => e.s === 'blocked').length
}

type AchievementRule = Omit<Achievement, 'unlockedAt'> & {
  test: (c: { stats: TodayStats; agents: readonly Agent[]; entries: readonly HistoryEntry[]; now: number }) => boolean
}

const hourOf = (t: number) => new Date(t).getHours()

export const ACHIEVEMENTS: readonly AchievementRule[] = [
  { id: 'kaffe', title: 'Første kop kaffe', description: 'En agent blev færdig i dag', test: (c) => c.entries.some((e) => e.s === 'done' && e.t > startOfDay(c.now) + 60_000) },
  { id: 'fuldt-hus', title: 'Fuldt hus', description: '5 agenter arbejdede på samme tid', test: (c) => c.stats.maxConcurrent >= 5 },
  { id: 'natteravn', title: 'Natteravn', description: 'En agent arbejdede efter kl. 22', test: (c) => c.entries.some((e) => e.s === 'working' && hourOf(e.t) >= 22) },
  { id: 'morgenfrisk', title: 'Morgenfrisk', description: 'En agent arbejdede før kl. 7', test: (c) => c.entries.some((e) => e.s === 'working' && hourOf(e.t) < 7 && e.t > startOfDay(c.now)) },
  { id: 'tusind-tak', title: 'Tusind tak', description: '1.000 værktøjskald på én dag', test: (c) => c.stats.toolCalls >= 1000 },
  { id: 'testpilot', title: 'Testpilot', description: '20 testkørsler på én dag', test: (c) => c.stats.tests >= 20 },
  { id: 'postbud', title: 'Postbud', description: '5 git push på én dag', test: (c) => c.stats.pushes >= 5 },
  { id: 'hjaelpsom', title: 'Hjælpsom', description: '10 subagenter på én dag', test: (c) => c.stats.subagents >= 10 },
  { id: 'ryddelig', title: 'Ryddelig', description: 'Sendte 3 spøgelser hjem på én dag', test: (c) => c.stats.sentHome >= 3 },
  { id: 'zen', title: 'Zen', description: '2 timer i træk med arbejde og uden blokeringer', test: (c) => longestCalm(c.entries, c.now) >= 120 },
  { id: 'tokenhaj', title: 'Tokenhaj', description: '5 mio. nye tokens på én dag', test: (c) => c.stats.tokens >= 5_000_000 },
  { id: 'veteran', title: 'Veteran', description: 'En session nåede level 7', test: (c) => c.agents.some((a) => a.level >= 7) }
]

/** Ids of rules that hold now but were not unlocked before. */
export function newAchievements(
  unlocked: Readonly<Record<string, number>>,
  ctx: Parameters<AchievementRule['test']>[0]
): string[] {
  return ACHIEVEMENTS.filter((a) => !(a.id in unlocked) && a.test(ctx)).map((a) => a.id)
}

export function achievementList(unlocked: Readonly<Record<string, number>>): Achievement[] {
  return ACHIEVEMENTS.map(({ id, title, description }) => ({ id, title, description, unlockedAt: unlocked[id] ?? null }))
}

/** "Hvad lavede mine agenter i dag?" as plain text for Teams. */
export function standupText(day: DayHistory, world: World, now: number): string {
  const segs = segmentsByKey(day.entries, now)
  const rows: { room: string; title: string; minutes: number }[] = []
  for (const [key, list] of Object.entries(segs)) {
    const minutes = Math.round(list.filter((s) => s.s === 'working').reduce((sum, s) => sum + s.to - s.from, 0) / 60000)
    const meta = day.meta[key]
    if (minutes > 0 && meta) rows.push({ room: meta.room, title: meta.title, minutes })
  }
  rows.sort((a, b) => a.room.localeCompare(b.room) || b.minutes - a.minutes)
  const [y, m, d] = day.day.split('-')
  const lines = [`Mine agenter i dag (${Number(d)}/${Number(m)}-${y}):`]
  for (const r of rows) lines.push(`- ${r.room}: ${r.title} (${duration(r.minutes * 60000)} arbejde)`)
  if (!rows.length) lines.push('- Ingen agenter har arbejdet i dag.')
  const s = world.stats
  lines.push(
    `I alt ${duration(s.workingMinutes * 60000)} agentarbejde, ${s.toolCalls} værktøjskald, ${s.tests} testkørsler og ${s.pushes} git push.`
  )
  return lines.join('\n')
}
