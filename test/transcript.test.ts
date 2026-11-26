import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyLines, emptyTranscript, lastToolOf, promptOf, rollDay, splitLines } from '../plugin/src/lib/transcript.ts'

const DAY = Date.parse('2026-11-17T00:00:00')
const at = (h: number) => new Date(DAY + h * 3_600_000).toISOString()
const usage = (input: number, read: number, out: number) => ({ input_tokens: input, cache_creation_input_tokens: 0, cache_read_input_tokens: read, output_tokens: out })
const line = (o: object) => JSON.stringify(o)

test('context comes from the last main-chain answer; tokens count once per request', () => {
  const t = emptyTranscript(DAY)
  applyLines(t, [
    line({ type: 'assistant', timestamp: at(-2), requestId: 'old', message: { usage: usage(10, 1000, 5) } }),
    line({ type: 'assistant', timestamp: at(9), requestId: 'r1', message: { model: 'claude-opus-5-5', usage: usage(4, 250_000, 10), content: [{ type: 'text' }] } }),
    line({ type: 'assistant', timestamp: at(9), requestId: 'r1', message: { usage: usage(4, 250_000, 40), content: [{ type: 'text' }] } }),
    line({ type: 'assistant', timestamp: at(9), isSidechain: true, requestId: 'side', message: { usage: usage(1, 5, 1) } })
  ])
  assert.equal(t.used, 250_004)
  assert.equal(t.model, 'claude-opus-5-5')
  assert.equal(t.tokens, 44) // r1 counted once with its largest output and without cache reads; yesterday and the sidechain not at all
})

test('tool calls count once per id and only today; tests and pushes are recognised', () => {
  const t = emptyTranscript(DAY)
  const tool = (id: string, name: string, input: object, h: number) =>
    line({ type: 'assistant', timestamp: at(h), message: { content: [{ type: 'tool_use', id, name, input }] } })
  applyLines(t, [
    tool('y', 'Bash', { command: 'ls' }, -1),
    tool('a', 'Bash', { command: 'yarn test app/models' }, 9),
    tool('a', 'Bash', { command: 'yarn test app/models' }, 9),
    tool('b', 'Bash', { command: 'git push origin feature/x' }, 10),
    tool('c', 'Read', { file_path: '/x.ts' }, 10)
  ])
  assert.equal(t.toolCalls, 3)
  assert.deepEqual(t.byTool, { Bash: 2, Read: 1 })
  assert.equal(t.tests, 1)
  assert.equal(t.pushes, 1)
  assert.equal(t.lastTool, 'Read')
  assert.equal(t.lastToolInput, '/x.ts')
})

test('title, last prompt and compaction are picked up; bad lines are skipped', () => {
  const t = emptyTranscript(DAY)
  applyLines(t, [
    '{not json',
    line({ type: 'ai-title', aiTitle: 'Tracking-review' }),
    line({ type: 'last-prompt', lastPrompt: '  ret   review-fundene  ' }),
    line({ type: 'system', subtype: 'compact_boundary', timestamp: at(11) })
  ])
  assert.equal(t.title, 'Tracking-review')
  assert.equal(t.lastPrompt, 'ret review-fundene')
  assert.equal(t.compactedAt, DAY + 11 * 3_600_000)
})

test('a new day resets the counters but keeps what the session looks like', () => {
  const t = emptyTranscript(DAY)
  t.toolCalls = 5
  t.title = 'X'
  rollDay(t, DAY + 86_400_000)
  assert.equal(t.toolCalls, 0)
  assert.equal(t.title, 'X')
})

test('splitLines carries a partial line to the next chunk', () => {
  const first = splitLines('{"a":1}\n{"b"', '')
  assert.deepEqual(first, { lines: ['{"a":1}'], carry: '{"b"' })
  assert.deepEqual(splitLines(':2}\n', first.carry), { lines: ['{"b":2}'], carry: '' })
})

test('lastToolOf finds the newest tool_use in a subagent tail', () => {
  const tail = ['partial…', line({ message: { content: [{ type: 'tool_use', name: 'Grep' }] } }), line({ message: { content: [{ type: 'tool_use', name: 'Read' }] } }), line({ type: 'user' })]
  assert.equal(lastToolOf(tail), 'Read')
})

test('a prompt is what the person typed: text, or the slash command with its arguments', () => {
  assert.equal(promptOf('  ret login-fejlen  '), 'ret login-fejlen')
  assert.equal(promptOf([{ type: 'text', text: 'kør testene' }]), 'kør testene')
  assert.equal(promptOf('<command-message>start-pbi</command-message>\n<command-name>/start-pbi</command-name>\n<command-args>156600</command-args>'), '/start-pbi 156600')
  assert.equal(promptOf([{ type: 'tool_result', content: 'ok' }]), null)
  assert.equal(promptOf('<system-reminder>noget</system-reminder>'), null)
  assert.equal(promptOf([{ type: 'text', text: '[Request interrupted by user]' }]), null)
})

test('"Hvor kom vi til?": the last three prompts, each with Claude\'s last text after it', () => {
  const t = emptyTranscript(DAY)
  const user = (text: string, extra: object = {}) => line({ type: 'user', timestamp: at(9), message: { content: text }, ...extra })
  const answer = (text: string, extra: object = {}) => line({ type: 'assistant', timestamp: at(9), message: { content: [{ type: 'text', text }] }, ...extra })
  applyLines(t, [
    user('første'),
    answer('svar 1'),
    user('anden'),
    user('injiceret', { isMeta: true }),
    answer('mellemsvar'),
    answer('svar 2'),
    user('tredje'),
    answer('fra en subagent', { isSidechain: true }),
    user('fjerde')
  ])
  assert.deepEqual(
    t.recent.map((e) => [e.prompt, e.answer]),
    [
      ['anden', 'svar 2'],
      ['tredje', null],
      ['fjerde', null]
    ]
  )
})

test('prompts are counted today only, and a new day starts them over', () => {
  const t = emptyTranscript(DAY)
  const user = (text: string, h: number, extra: object = {}) => line({ type: 'user', timestamp: at(h), message: { content: text }, ...extra })
  applyLines(t, [user('i går', -3), user('ret testen', 9), user('<system-reminder>x</system-reminder>', 9), user('noget meta', 9, { isMeta: true }), user('push ikke', 10)])
  assert.equal(t.prompts, 2)
  rollDay(t, DAY + 86_400_000)
  assert.equal(t.prompts, 0)
})
