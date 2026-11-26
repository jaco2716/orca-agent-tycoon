// Orca orchestration records: only runs whose coordinator is on the floor, open gates, workers by terminal.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { liveRuns, openGates, orchestrationOf } from '../plugin/src/lib/orchestration.ts'

const agents = [
  { key: 'pane:boss', terminal: 'term_boss' },
  { key: 'pane:w1', terminal: 'term_w1' },
  { key: 'chat', terminal: null }
]

test('a run counts only while its coordinator is a live agent; the legacy run never', () => {
  const runs = liveRuns(
    [
      { id: 'run_legacy_local', objective: 'Legacy', coordinator_handle: null, legacy: 1 },
      { id: 'run_1', objective: 'Sprint 12', coordinator_handle: 'term_boss' },
      { id: 'run_2', objective: 'Gammel', coordinator_handle: 'term_closed' }
    ],
    agents
  )
  assert.deepEqual(runs, [{ id: 'run_1', objective: 'Sprint 12', coordinatorKey: 'pane:boss' }])
})

test('gates still waiting are kept, with their question and age; resolved ones go', () => {
  const gates = openGates([
    { id: 'g1', question: 'Skal DTO-feltet hedde ambassadorId?', status: 'pending', created_at: '2026-11-20T09:00:00Z' },
    { id: 'g2', question: 'Done', status: 'resolved' },
    { gate_id: 'g3', question: null },
    { question: 'uden id' }
  ])
  assert.deepEqual(gates, [
    { id: 'g1', question: 'Skal DTO-feltet hedde ambassadorId?', since: Date.parse('2026-11-20T09:00:00Z') },
    { id: 'g3', question: 'En beslutning venter', since: 0 }
  ])
})

test('workers are matched to agents by terminal handle; unknown ones are left out', () => {
  const o = orchestrationOf({ id: 'run_1', objective: 'Sprint 12', coordinatorKey: 'pane:boss' }, [], [{ terminal_handle: 'term_w1' }, { terminalHandle: 'term_gone' }], agents)
  assert.deepEqual(o.workerKeys, ['pane:w1'])
  assert.deepEqual(o.gates, [])
})
