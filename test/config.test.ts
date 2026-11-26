// The person's setup: defaults for what is missing, checks on what ends up in URLs, and the form's text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_CONFIG, fill, opsFromText, opsToText, parseConfig, pipelinesFromText, pipelinesToText, splitList } from '../plugin/src/lib/config.ts'

test('a missing or broken file gives the defaults: everything optional is off', () => {
  assert.deepEqual(parseConfig(null), DEFAULT_CONFIG)
  assert.deepEqual(parseConfig('nonsense'), DEFAULT_CONFIG)
  const c = parseConfig({ adoOrg: 'min-org', prompts: { feature: '/start {ref}' } })
  assert.equal(c.adoOrg, 'min-org')
  assert.equal(c.prompts.feature, '/start {ref}')
  assert.equal(c.prompts.review, DEFAULT_CONFIG.prompts.review, 'prompts left out keep their default')
})

test('values that go into URLs are checked: a plain organisation name and whole pipeline ids', () => {
  assert.equal(parseConfig({ adoOrg: 'evil/../org' }).adoOrg, '')
  assert.equal(parseConfig({ adoOrg: 'org?x=1' }).adoOrg, '')
  const c = parseConfig({
    pipelines: [
      { name: 'App', project: 'Mobil app', builds: [101, 1.5, -2, 'x'] },
      { name: 'API', project: 'Backend', release: 7 },
      { name: 'Tom', project: 'Backend' },
      { name: '', project: 'Backend', release: 3 }
    ],
    workItemDigits: 99
  })
  assert.deepEqual(c.pipelines, [
    { name: 'App', project: 'Mobil app', builds: [101] },
    { name: 'API', project: 'Backend', release: 7 }
  ])
  assert.equal(c.workItemDigits, DEFAULT_CONFIG.workItemDigits)
})

test('the setup form edits pipelines and buttons as lines, and back', () => {
  const pipelines = [
    { name: 'App', project: 'Mobil app', builds: [101, 102] },
    { name: 'API', project: 'Backend', release: 7 }
  ]
  assert.equal(pipelinesToText(pipelines), 'App | Mobil app | build 101, 102\nAPI | Backend | release 7')
  assert.deepEqual(pipelinesFromText(pipelinesToText(pipelines)), pipelines)
  assert.deepEqual(pipelinesFromText('halv linje\nX | Y | deploy 3\n'), [], 'lines it cannot read are left out')
  const ops = [
    { label: 'Deploy', prompt: '/ship:ship | til uat' },
    { label: 'Mails', prompt: '/mails' }
  ]
  assert.deepEqual(opsFromText(opsToText(ops)), ops)
  assert.deepEqual(opsFromText('= uden navn\nuden besked =\n'), [])
  assert.deepEqual(splitList(' Mobilapp , ,Backend'), ['Mobilapp', 'Backend'])
})

test('prompts fill in the link and the PR number', () => {
  assert.equal(fill('/start-pbi {ref}', { ref: 'https://x/1' }), '/start-pbi https://x/1')
  assert.equal(fill('/post-pr {pr}', { pr: 25388 }), '/post-pr 25388')
  assert.equal(fill('Svar på !{pr}', {}), 'Svar på !')
})
