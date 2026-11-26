// Filtering the PBI list: by person ("mine", everyone, or one assignee) and by the states shown.
import type { WorkItem } from '../protocol.ts'

export interface BacklogFilter {
  /** 'mine', 'all' or an assignee's e-mail. */
  person: string
  /** States to show. */
  shown: ReadonlySet<string>
}

/** States hidden until asked for: finished or parked work. */
const CLOSED = new Set(['Done', 'Paused'])

export function defaultShown(states: readonly string[]): Set<string> {
  return new Set(states.filter((s) => !CLOSED.has(s)))
}

export function byPerson(items: readonly WorkItem[], person: string, me: string | null): WorkItem[] {
  if (person === 'all') return [...items]
  const who = person === 'mine' ? me : person
  return items.filter((w) => !!who && w.assignee === who)
}

export function filterItems(items: readonly WorkItem[], f: BacklogFilter, me: string | null): WorkItem[] {
  return byPerson(items, f.person, me).filter((w) => f.shown.has(w.state))
}

/** The states that occur, in board order, with their counts (for the chips). */
export function stateCounts(items: readonly WorkItem[], states: readonly string[]): { state: string; count: number }[] {
  const known = [...states, ...new Set(items.map((w) => w.state).filter((s) => !states.includes(s)))]
  return known.map((state) => ({ state, count: items.filter((w) => w.state === state).length })).filter((c) => c.count > 0)
}
