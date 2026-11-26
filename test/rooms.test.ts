import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_CONFIG } from '../plugin/src/lib/config.ts'
import { canTakeTask, defaultPrompt, defaultRoomName, kindOfRef, quickActions, quickPrompt, refNumber, validBase, validRoomName } from '../plugin/src/lib/rooms.ts'

const P = DEFAULT_CONFIG.prompts

test('refNumber reads PBI and PR links, numbers and #/! forms', () => {
  assert.equal(refNumber('https://dev.azure.com/example-org/Mobil%20app/_workitems/edit/156600'), 156600)
  assert.equal(refNumber('https://dev.azure.com/example-org/Backend/_git/Mobilapp/pullrequest/25596?_a=files'), 25596)
  assert.equal(refNumber(' 156600 '), 156600)
  assert.equal(refNumber('#156600'), 156600)
  assert.equal(refNumber('!25596'), 25596)
  assert.equal(refNumber('ret login-fejlen'), null)
})

test('the room name and first message follow the kind and the link', () => {
  const pbi = 'https://dev.azure.com/example-org/x/_workitems/edit/156600'
  assert.equal(defaultRoomName('feature', pbi), '156600')
  assert.equal(defaultPrompt('feature', pbi, { ...P, feature: '/start-pbi {ref}' }), `/start-pbi ${pbi}`, 'your own skill from the config')
  assert.equal(defaultRoomName('review', '25596'), 'pr-25596')
  assert.match(defaultPrompt('review', '25596', P), /^Review PR !25596\. .*post intet i PR'en/)
  assert.equal(defaultRoomName('other', pbi), '')
  assert.equal(defaultPrompt('feature', '  ', P), '')
})

test('names and start points that would confuse git or the CLI are refused', () => {
  assert.equal(validRoomName('156600-ny-feature'), true)
  assert.equal(validRoomName('pr-25596'), true)
  assert.equal(validRoomName('-rm'), false)
  assert.equal(validRoomName('med mellemrum'), false)
  assert.equal(validRoomName('../ud'), false)
  assert.equal(validBase('origin/master'), true)
  assert.equal(validBase(''), true)
  assert.equal(validBase('--force'), false)
  assert.equal(validBase('origin/master; rm'), false)
})

test('quick buttons fit the room: no PR yet, a PR to post, comments to fix', () => {
  const pr = (status: 'active' | 'completed', threads: number) =>
    ({ id: 25388, title: 'x', url: '', status, ci: 'none', review: 'none', approvals: 0, threads, unanswered: threads, mine: true }) as const
  const room = { branch: 'feature/156437-tracking', repo: 'Mobilapp', path: '/wt', pr: null }
  const sim = ['Mobilapp']
  const config = { simRepos: sim, prompts: { ...P, postPr: '/post-pr {pr}' } }
  assert.deepEqual(quickActions(room, sim), ['createPr', 'testInSim', 'runTests'])
  assert.deepEqual(quickActions({ ...room, repo: 'Backend', pr: pr('active', 2) }, sim), ['postPr', 'runTests', 'fixReview'])
  assert.deepEqual(quickActions({ ...room, pr: pr('completed', 0) }, sim), [], 'a merged room is done')
  assert.deepEqual(quickActions({ ...room, branch: 'master' }, sim), ['testInSim', 'runTests'])
  assert.deepEqual(quickActions({ ...room, path: null }, sim), [])
  assert.equal(quickPrompt('postPr', { ...room, pr: pr('active', 0) }, config), '/post-pr 25388')
  assert.match(quickPrompt('fixReview', { ...room, pr: pr('active', 1) }, config) ?? '', /PR !25388.*push ikke/)
  assert.equal(quickPrompt('fixReview', room, config), null, 'a button the room does not offer sends nothing')
})

test('a quick task goes straight to an agent only when it is an idle, live terminal', () => {
  const agent = { outside: false, live: true, terminal: 'term_1', state: 'done' as const }
  assert.equal(canTakeTask(agent), true)
  assert.equal(canTakeTask({ ...agent, terminal: null }), false, 'a chat cannot be written to')
  assert.equal(canTakeTask({ ...agent, state: 'blocked' }), false, 'never into a permission prompt')
  assert.equal(canTakeTask({ ...agent, state: 'waiting' }), false, 'never into a question')
  assert.equal(canTakeTask({ ...agent, state: 'working' }), false)
  assert.equal(canTakeTask({ ...agent, live: false }), false)
})

test('a pasted link tells the kind: a PR means a review, a work item a feature; a bare number cannot tell', () => {
  assert.equal(kindOfRef('https://dev.azure.com/example-org/Backend/_git/Api/pullrequest/25845'), 'review')
  assert.equal(kindOfRef('!25845'), 'review')
  assert.equal(kindOfRef('https://dev.azure.com/example-org/Mobil%20app/_workitems/edit/156600'), 'feature')
  assert.equal(kindOfRef('#156600'), 'feature')
  assert.equal(kindOfRef('156600'), null)
  assert.equal(kindOfRef(''), null)
})

test('a review reads in two rounds, writes no code and posts nothing', () => {
  const prompt = defaultPrompt('review', 'https://dev.azure.com/x/_git/r/pullrequest/25845', P)
  assert.match(prompt, /to runder med subagents/)
  assert.match(prompt, /Ret ikke kode/)
  assert.match(prompt, /post intet i PR'en/)
})

test('the ops room and bots have none of the PBI room buttons', () => {
  assert.deepEqual(quickActions({ branch: '', repo: 'Drift', path: '/x/Drift', pr: null, ops: true }, []), [])
  assert.deepEqual(quickActions({ branch: '', repo: 'Bots', path: '/x/.orca/bots/status', pr: null, bot: 'b2' }, []), [], 'a bot is run by its automations')
})
