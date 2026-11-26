// Orca orchestration runs, as `orca orchestration run-list|gate-list|worker-list --json` answer them:
// which live agent coordinates, which work for it, and the decisions it waits for. Pure; the worker
// reads. Field names are read leniently because the CLI's full records are not documented.
import type { Agent, Gate, Orchestration } from '../protocol.ts'

type Raw = Record<string, unknown>

const text = (r: Raw, ...keys: string[]): string | null => {
  for (const k of keys) if (typeof r[k] === 'string' && r[k]) return r[k] as string
  return null
}

/** Runs whose coordinator is a live agent on the floor: the only ones worth asking for gates. */
export function liveRuns(runs: readonly Raw[], agents: readonly Pick<Agent, 'key' | 'terminal'>[]): { id: string; objective: string; coordinatorKey: string }[] {
  const byTerminal = new Map(agents.filter((a) => a.terminal).map((a) => [a.terminal!, a.key]))
  return runs.flatMap((r) => {
    const id = text(r, 'id')
    const handle = text(r, 'coordinator_handle', 'coordinatorHandle')
    const key = handle ? byTerminal.get(handle) : undefined
    return id && key && !r.legacy ? [{ id, objective: text(r, 'objective') ?? 'Orchestration', coordinatorKey: key }] : []
  })
}

/** Gates still waiting: anything not resolved, cancelled or closed. */
export function openGates(gates: readonly Raw[]): Gate[] {
  return gates.flatMap((g) => {
    const id = text(g, 'id', 'gate_id', 'gateId')
    const status = text(g, 'status') ?? 'pending'
    if (!id || /resolv|cancel|clos|done|answer/i.test(status)) return []
    const since = Date.parse(text(g, 'created_at', 'createdAt') ?? '')
    return [{ id, question: text(g, 'question') ?? 'En beslutning venter', since: Number.isFinite(since) ? since : 0 }]
  })
}

/** Worker agents on the floor, matched by their terminal handle. */
export function workerKeys(workers: readonly Raw[], agents: readonly Pick<Agent, 'key' | 'terminal'>[]): string[] {
  const byTerminal = new Map(agents.filter((a) => a.terminal).map((a) => [a.terminal!, a.key]))
  return workers.flatMap((w) => {
    const key = byTerminal.get(text(w, 'terminal_handle', 'terminalHandle', 'handle', 'terminal') ?? '')
    return key ? [key] : []
  })
}

export function orchestrationOf(
  run: { id: string; objective: string; coordinatorKey: string },
  gates: readonly Raw[],
  workers: readonly Raw[],
  agents: readonly Pick<Agent, 'key' | 'terminal'>[]
): Orchestration {
  return { runId: run.id, objective: run.objective, coordinatorKey: run.coordinatorKey, workerKeys: workerKeys(workers, agents), gates: openGates(gates) }
}
