import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Agent, AgentState, HistoryEntry, World } from '../plugin/src/protocol.ts'
import { diffStates, longestCalm, maxConcurrent, newAchievements, segmentsByKey, standupText, workingMinutes } from '../plugin/src/lib/history.ts'

const DAY = Date.parse('2026-11-17T00:00:00')
const MIN = 60_000
const NOW = DAY + 10 * 60 * MIN
const agent = (key: string, state: AgentState, since: number) => ({ key, state, since }) as Agent

test('diffStates dates a first sighting to when the state began, never before today', () => {
  const entries = diffStates(new Map(), [agent('a', 'working', NOW - 5 * MIN), agent('b', 'done', DAY - 60 * MIN)], NOW)
  assert.deepEqual(entries, [
    { k: 'a', s: 'working', t: NOW - 5 * MIN },
    { k: 'b', s: 'done', t: DAY }
  ])
})

test('diffStates records changes now and agents that left as gone', () => {
  const prev = new Map<string, AgentState>([
    ['a', 'working'],
    ['b', 'done'],
    ['c', 'waiting']
  ])
  const entries = diffStates(prev, [agent('a', 'blocked', 0), agent('b', 'done', 0)], NOW)
  assert.deepEqual(entries, [
    { k: 'a', s: 'blocked', t: NOW },
    { k: 'c', s: 'gone', t: NOW }
  ])
})

const log: HistoryEntry[] = [
  { k: 'a', s: 'working', t: NOW - 180 * MIN },
  { k: 'b', s: 'working', t: NOW - 150 * MIN },
  { k: 'b', s: 'blocked', t: NOW - 120 * MIN },
  { k: 'b', s: 'working', t: NOW - 115 * MIN },
  { k: 'a', s: 'done', t: NOW - 60 * MIN },
  { k: 'b', s: 'gone', t: NOW - 30 * MIN }
]

test('segments, working minutes, concurrency and calm stretches add up', () => {
  const segs = segmentsByKey(log, NOW)
  assert.deepEqual(segs.b.map((s) => s.s), ['working', 'blocked', 'working'])
  assert.equal(segs.a.at(-1)?.to, NOW) // the current state runs until now
  assert.equal(workingMinutes(log, NOW), 120 + 30 + 85)
  assert.equal(maxConcurrent(log, NOW), 2)
  assert.equal(longestCalm(log, NOW), 85) // from b's return until b left; a stopped earlier
})

test('achievements unlock once', () => {
  const stats = { toolCalls: 1200, tests: 0, pushes: 0, subagents: 0, sentHome: 0, tokens: 0, maxConcurrent: 1 } as World['stats']
  const ctx = { stats, agents: [], entries: log, now: NOW }
  const first = newAchievements({}, ctx)
  assert.ok(first.includes('tusind-tak'))
  assert.ok(first.includes('kaffe'))
  assert.deepEqual(newAchievements({ 'tusind-tak': NOW, kaffe: NOW }, ctx), [])
})

test('the standup lists each agent that worked, with totals', () => {
  const world = { stats: { workingMinutes: 235, toolCalls: 500, tests: 3, pushes: 1 } } as World
  const text = standupText({ day: '2026-11-17', entries: log, meta: { a: { title: 'Tracking-review', room: 'Mobilapp · 156437 · tracking' }, b: { title: 'Kort', room: 'Mobilapp · 156508 · kort' } } }, world, NOW)
  assert.equal(
    text,
    [
      'Mine agenter i dag (17/11-2026):',
      '- Mobilapp · 156437 · tracking: Tracking-review (2 t 0 min arbejde)',
      '- Mobilapp · 156508 · kort: Kort (1 t 55 min arbejde)',
      'I alt 3 t 55 min agentarbejde, 500 værktøjskald, 3 testkørsler og 1 git push.'
    ].join('\n')
  )
})
