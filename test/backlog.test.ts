import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { WorkItem } from '../plugin/src/protocol.ts'
import { byPerson, defaultShown, filterItems, stateCounts } from '../plugin/src/lib/backlog.ts'
import { slugRoomName } from '../plugin/src/lib/rooms.ts'

const item = (id: number, state: string, assignee: string | null): WorkItem => ({
  id,
  type: 'Product Backlog Item',
  title: `PBI ${id}`,
  state,
  assignee,
  assigneeName: assignee,
  tags: '',
  url: `https://dev.azure.com/x/_workitems/edit/${id}`
})

const items = [item(1, 'New', 'me@example.com'), item(2, 'In Progress', 'me@example.com'), item(3, 'In Review', 'kim@example.com'), item(4, 'Done', 'me@example.com'), item(5, 'New', null)]
const STATES = ['New', 'Approved', 'In Progress', 'In Review', 'Done', 'Paused']

test('finished and parked work is hidden until asked for', () => {
  assert.deepEqual([...defaultShown(STATES)], ['New', 'Approved', 'In Progress', 'In Review'])
})

test('"Mine", everyone or one person', () => {
  assert.deepEqual(byPerson(items, 'mine', 'me@example.com').map((w) => w.id), [1, 2, 4])
  assert.deepEqual(byPerson(items, 'all', 'me@example.com').map((w) => w.id), [1, 2, 3, 4, 5])
  assert.deepEqual(byPerson(items, 'kim@example.com', 'me@example.com').map((w) => w.id), [3])
  assert.deepEqual(byPerson(items, 'mine', null), [], 'without a known user "Mine" is empty, not everything')
})

test('the list combines person and states, and the chips count per state in board order', () => {
  const shown = defaultShown(STATES)
  assert.deepEqual(filterItems(items, { person: 'mine', shown }, 'me@example.com').map((w) => w.id), [1, 2])
  assert.deepEqual(filterItems(items, { person: 'all', shown: new Set(['Done']) }, null).map((w) => w.id), [4])
  assert.deepEqual(stateCounts(items, STATES), [
    { state: 'New', count: 2 },
    { state: 'In Progress', count: 1 },
    { state: 'In Review', count: 1 },
    { state: 'Done', count: 1 }
  ])
})

test('a room name from a PBI title is short, readable and safe for git', () => {
  assert.equal(slugRoomName(154944, 'Ambassadør: modal der opfordrer til at henvise efter handel'), '154944-ambassadoer-modal-der-opfordrer-til-at')
  assert.equal(slugRoomName(156010, 'Token-håndtering: forny access-token før udløb'), '156010-token-haandtering-forny-access-token')
  assert.equal(slugRoomName(1, '!!!'), '1')
})
