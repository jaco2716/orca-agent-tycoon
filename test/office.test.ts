// Layout, routes and the cast: where characters go for each state.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Agent, Room, World } from '../plugin/src/protocol.ts'
import { DEFAULT_CONFIG } from '../plugin/src/lib/config.ts'
import { activityOf } from '../plugin/src/lib/tools.ts'
import { computeLayout, route } from '../plugin/src/panel/layout.ts'
import { Cast, GUEST } from '../plugin/src/panel/actors.ts'

const NOW = Date.parse('2026-11-17T10:00:00')
const MIN = 60_000
const room: Room = {
  id: 'wt', repo: 'Mobilapp', branch: 'master', label: 'master', pbi: null, prUrl: null, focused: true, lastActivityAt: 0,
  path: '/repo', main: true, ops: false, bot: null, pr: null, git: null, pbiState: null, finished: false, effort: null
}

function agent(key: string, over: Partial<Agent>): Agent {
  return {
    key, roomId: 'wt', kind: 'claude', title: key, state: 'working', outcome: null, since: NOW - MIN, updatedAt: NOW - MIN,
    tool: null, toolInput: null, prompt: null, lastMessage: null, terminal: null, sessionId: null, pid: null, live: true,
    outside: false, unseen: false, parentKey: null, context: null, compactedAt: null, helpers: [], toolCallsToday: 0, level: 1, recent: [], ...over
  }
}

function world(agents: Agent[]): World {
  return {
    at: NOW, rooms: [room], agents, robots: [], repos: [], employeeOfDay: null, problem: null, achievements: [],
    settings: { privacy: false, sound: false, sleepAfterMinutes: 30, ghostAfterHours: 24 },
    stats: {} as World['stats'], prTasks: [], pipelines: [], effort: {}, adoProblem: null, orchestrations: [],
    config: DEFAULT_CONFIG, setup: false
  }
}

test('tools send characters to the right furniture', () => {
  assert.equal(activityOf('Read', null), 'books')
  assert.equal(activityOf('Edit', null), 'desk')
  assert.equal(activityOf('Bash', 'yarn test app'), 'lab')
  assert.equal(activityOf('Bash', 'git push origin x'), 'mail')
  assert.equal(activityOf('Bash', 'sqlcmd -S server'), 'archive')
  assert.equal(activityOf('Bash', 'ls -la'), 'rack')
  assert.equal(activityOf('WebFetch', null), 'window')
  assert.equal(activityOf('mcp__maestro__run', null), 'phone')
  assert.equal(activityOf('AskUserQuestion', null), 'boss')
})

test('the layout has a desk per agent, and routes go through the corridor', () => {
  const needs = (desks: number) => ({ desks: new Map([['wt', desks]]), queue: 1, lounge: 0, sleepers: 0, ghosts: 0, outside: 0, pipelines: 0, robots: 0 })
  const L = computeLayout([room], needs(3), 220)
  assert.equal(L.islands[0].cells.length, 3)
  const nobody = computeLayout([room], needs(0), 220)
  assert.equal(nobody.islands[0].cells.length, 0)
  assert.ok(nobody.islands[0].h < L.islands[0].h, 'a room nobody sits in is a short strip')
  assert.equal(computeLayout([], { ...needs(0), desks: new Map() }, 220).islands.length, 0)
  for (const cell of L.islands[0].cells) assert.ok(cell.x >= L.islands[0].x - 2 && cell.x + 8 <= L.W, 'seats stay inside the panel')
  const seat = L.islands[0].cells[0].seat
  const floor = L.facilities.floor!.spots[0]
  const path = route(seat, seat, floor, L)
  assert.deepEqual(path.at(-1), { x: floor.x, y: floor.y })
  assert.ok(path.some((p) => p.x === L.corridorX), 'it changes lanes in the corridor')
})

test('each state puts its character in the right place', () => {
  const cast = new Cast()
  const w = world([
    agent('typing', { tool: 'Edit' }),
    agent('testing', { tool: 'Bash', toolInput: 'yarn test' }),
    agent('pushing', { tool: 'Bash', toolInput: 'git push origin x' }),
    agent('blocked', { state: 'blocked' }),
    agent('asking', { state: 'waiting' }),
    agent('break', { state: 'done', since: NOW - 5 * MIN }),
    agent('asleep', { state: 'done', since: NOW - 90 * MIN }),
    agent('ghost', { state: 'done', since: NOW - 30 * 60 * MIN, updatedAt: NOW - 30 * 60 * MIN }),
    agent('away', { roomId: null, outside: true })
  ])
  const o = { sleepAfterMs: 30 * MIN, ghostAfterMs: 24 * 60 * MIN }
  const L = computeLayout(w.rooms, { desks: cast.deskNeeds(w), queue: 1, lounge: 1, sleepers: 1, ghosts: 1, outside: 1, pipelines: 0, robots: 0 }, 300)
  cast.sync(w, L, NOW, o)
  const spot = (key: string) => cast.actors.get(key)!.target!.id.split(':')[0]
  assert.equal(spot('typing'), 'floor', 'working agents go to the dance floor')
  assert.equal(spot('testing'), 'floor')
  assert.equal(spot('pushing'), 'pole')
  assert.equal(cast.actors.get('typing')!.wantPose, 'dance')
  assert.equal(cast.actors.get('testing')!.wantPose, 'split')
  assert.equal(cast.actors.get('pushing')!.wantPose, 'pole')
  assert.equal(spot('blocked'), 'queue')
  assert.equal(spot('asking'), 'seat')
  assert.equal(spot('break'), 'coffee')
  assert.equal(spot('asleep'), 'sofa')
  assert.equal(spot('ghost'), 'ghost')
  assert.equal(spot('away'), 'outside')
  assert.equal(cast.actors.get('blocked')!.bubble, '!')
  assert.equal(cast.actors.get('asking')!.bubble, '?')
  assert.equal(cast.actors.get('asleep')!.bubble, 'z')
})

test('helpers appear for subagents and walk back to their agent when done', () => {
  const cast = new Cast()
  const o = { sleepAfterMs: 30 * MIN, ghostAfterMs: 24 * 60 * MIN }
  const helper = { id: 'h1', type: 'Explore', description: 'find', background: true, tool: 'Grep', startedAt: NOW }
  const busy = world([agent('a', { tool: 'Edit', helpers: [helper] })])
  const L = computeLayout(busy.rooms, { desks: cast.deskNeeds(busy), queue: 0, lounge: 0, sleepers: 0, ghosts: 0, outside: 0, pipelines: 0, robots: 0 }, 300)
  cast.sync(busy, L, NOW, o)
  assert.equal(cast.actors.get('h:h1')!.target!.id.split(':')[0], 'beside', 'a helper keeps to its agent')
  assert.equal(cast.actors.get('h:h1')!.wantPose, 'dance', 'and dances when it dances')
  cast.sync(world([agent('a', { state: 'done', helpers: [helper] })]), L, NOW, o)
  assert.equal(cast.actors.get('h:h1')!.wantPose, 'dance', 'and keeps dancing while its agent idles, as with a background workflow')
  assert.equal(cast.actors.get('h:h1')!.target!.id.split(':')[0], 'floor', 'on the dance floor, not beside its idle agent')
  cast.sync(world([agent('a', { tool: 'Edit' })]), L, NOW, o)
  assert.equal(cast.actors.get('h:h1')!.leaving, 'parent')
  for (let i = 0; i < 200; i++) cast.step(0.1, NOW + i * 100)
  assert.equal(cast.actors.has('h:h1'), false)
})

test('a room has one desk per agent, and only someone outside the smaller room moves', () => {
  const cast = new Cast()
  const o = { sleepAfterMs: 30 * MIN, ghostAfterMs: 24 * 60 * MIN }
  const sync = (keys: string[]) => {
    const w = world(keys.map((k, i) => agent(k, { state: 'waiting', since: NOW - (10 - i) * MIN })))
    const L = computeLayout(w.rooms, { desks: cast.deskNeeds(w), queue: 0, lounge: 0, sleepers: 0, ghosts: 0, outside: 0, pipelines: 0, robots: 0 }, 300)
    cast.sync(w, L, NOW, o)
    const cells = L.islands[0].cells
    return { free: cells.filter((c) => !cast.ownerOf('wt', c.index)).length, desk: (k: string) => cast.actors.get(k)!.target!.id }
  }
  assert.equal(sync(['a', 'b', 'c']).free, 0)
  const afterOne = sync(['b', 'c']) // a leaves desk 0 and the room shrinks to two: b stays, c moves into desk 0
  assert.equal(afterOne.free, 0)
  assert.equal(afterOne.desk('b'), 'seat:wt:1')
  assert.equal(afterOne.desk('c'), 'seat:wt:0')
  const afterTwo = sync(['c']) // one desk left, and c already sits at it
  assert.equal(afterTwo.free, 0)
  assert.equal(afterTwo.desk('c'), 'seat:wt:0')
})

test('the pipelines get one conveyor belt each, inside the office and below the lounge', () => {
  const L = computeLayout([room], { desks: new Map([['wt', 1]]), queue: 0, lounge: 0, sleepers: 0, ghosts: 0, outside: 0, pipelines: 4, robots: 1 }, 220)
  assert.equal(L.pipelines!.lanes.length, 4)
  for (const lane of L.pipelines!.lanes) assert.ok(lane.x + lane.w <= L.W && lane.y > L.lounge.y + L.lounge.h)
  assert.ok(L.robots!.y > L.pipelines!.y + L.pipelines!.h, 'the robots come after the belts')
  const none = computeLayout([room], { desks: new Map([['wt', 1]]), queue: 0, lounge: 0, sleepers: 0, ghosts: 0, outside: 0, pipelines: 0, robots: 0 }, 220)
  assert.equal(none.pipelines, null)
})

test('a finished agent you have not seen waits at your booth; a coordinator stands beside it', () => {
  const cast = new Cast()
  const w = { ...world([agent('turn', { state: 'done', since: NOW - 5 * MIN, unseen: true }), agent('boss', { state: 'done', since: NOW - 5 * MIN })]) }
  w.orchestrations = [{ runId: 'r', objective: 'Sprint 12', coordinatorKey: 'boss', workerKeys: [], gates: [] }]
  const o = { sleepAfterMs: 30 * MIN, ghostAfterMs: 24 * 60 * MIN }
  const L = computeLayout(w.rooms, { desks: cast.deskNeeds(w), queue: 1, lounge: 0, sleepers: 0, ghosts: 0, outside: 0, pipelines: 0, robots: 0 }, 300)
  cast.sync(w, L, NOW, o)
  assert.equal(cast.actors.get('turn')!.target!.id.split(':')[0], 'queue')
  assert.equal(cast.actors.get('turn')!.bubble, '✓')
  assert.equal(cast.actors.get('boss')!.target!.id, 'host')
})

test('each room is a table with seats behind and in front; the dance floor has a pole and keeps a place for the guest', () => {
  const needs = (n: number) => ({ desks: new Map([['wt', n]]), queue: 0, lounge: 0, sleepers: 0, ghosts: 0, outside: 0, pipelines: 0, robots: 0 })
  const L = computeLayout([room], needs(3), 232)
  const [table] = L.islands[0].tables
  const [a, b, c] = L.islands[0].cells
  assert.ok(a.y < table.y && c.y < table.y, 'the first and third sit behind the table')
  assert.ok(b.y > table.y, 'the second sits in front')
  for (const cell of L.islands[0].cells) assert.ok(cell.x >= table.x && cell.x + 8 <= table.x + table.w, 'every seat is at the table')
  const d = L.dance
  assert.ok(d.y > L.reception.y, 'the dance floor is in front of the DJ booth')
  const spots = [...L.facilities.floor!.spots, ...L.facilities.pole!.spots]
  for (const s of spots) assert.ok(s.x >= d.x && s.x + 8 <= d.x + d.w && s.y >= d.y && s.y + 12 <= d.y + d.h, `${s.id} is on the floor`)
  assert.ok(!spots.some((s) => s.x === d.guest.x && s.y === d.guest.y), 'the guest has his own place')
  for (const W of [150, 232, 466]) {
    const at = computeLayout([room], needs(9), W)
    for (const it of at.wall) assert.ok(it.x >= 0 && it.x + it.w <= W, `the wall fits at ${W}`)
    assert.ok(at.facilities.floor!.spots.length >= 4, `room to dance at ${W}`)
  }
})

test('the guest joins when three agents work at once, and leaves when the party calms down', () => {
  const cast = new Cast()
  const o = { sleepAfterMs: 30 * MIN, ghostAfterMs: 24 * 60 * MIN }
  const party = (n: number) => world(Array.from({ length: 6 }, (_, i) => agent(`a${i}`, i < n ? { tool: 'Edit' } : { state: 'done', since: NOW - 5 * MIN })))
  const L = computeLayout([room], { desks: new Map([['wt', 6]]), queue: 0, lounge: 6, sleepers: 0, ghosts: 0, outside: 0, pipelines: 0, robots: 0 }, 300)
  cast.sync(party(2), L, NOW, o)
  assert.equal(cast.actors.has(GUEST.key), false, 'two is not enough')
  cast.sync(party(3), L, NOW, o)
  const guest = cast.actors.get(GUEST.key)!
  assert.equal(guest.kind, 'guest')
  assert.equal(guest.target!.id, 'guest')
  cast.sync(party(1), L, NOW, o)
  assert.equal(guest.leaving, 'door')
})

test('subagents count for the party: one idle agent with three helpers brings the guest', () => {
  const cast = new Cast()
  const o = { sleepAfterMs: 30 * MIN, ghostAfterMs: 24 * 60 * MIN }
  const helpers = ['h1', 'h2', 'h3'].map((id) => ({ id, type: 'workflow-subagent', description: '', background: false, tool: null, startedAt: NOW }))
  const w = world([agent('a', { state: 'done', helpers })])
  const L = computeLayout([room], { desks: new Map([['wt', 1]]), queue: 0, lounge: 1, sleepers: 0, ghosts: 0, outside: 0, pipelines: 0, robots: 0 }, 300)
  cast.sync(w, L, NOW, o)
  assert.equal(cast.actors.has(GUEST.key), true)
})

test('a bot is not a room: it sits at its station under Automatik, before the robots, and stays there', () => {
  const bot: Room = { ...room, id: 'bot', repo: 'Bots', label: 'App support mail', main: false, bot: 'b1', path: '/x/.orca/bots/app-support-mail' }
  const w = world([agent('mails', { roomId: 'bot', state: 'done', since: NOW - 30 * 60 * MIN, updatedAt: NOW - 30 * 60 * MIN }), agent('typing', { tool: 'Edit' })])
  w.rooms = [room, bot]
  const cast = new Cast()
  const o = { sleepAfterMs: 30 * MIN, ghostAfterMs: 24 * 60 * MIN }
  const L = computeLayout(w.rooms, { desks: cast.deskNeeds(w), queue: 0, lounge: 0, sleepers: 0, ghosts: 0, outside: 0, pipelines: 0, robots: 2 }, 232)
  assert.deepEqual(L.islands.map((i) => i.room.id), ['wt'], 'no island for the bot')
  const station = L.robots!.stations[0]
  assert.equal(station.roomId, 'bot')
  assert.ok(station.y > L.lounge.y, 'the station is down under Automatik')
  assert.equal(L.robots!.spots.length, 2)
  assert.ok(L.robots!.spots.every((s) => s.x > station.x + station.w || s.y > station.y), 'the robots come after the bots')
  cast.sync(w, L, NOW, o)
  assert.equal(cast.actors.get('mails')!.target!.id, 'bot:bot:0', 'an old, finished bot stays at its station, no ghost or sofa')
  assert.equal(cast.actors.get('mails')!.bubble, null)
})
