// What the office makes of Azure DevOps answers: CI, votes, threads, your queue and pipeline runs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Agent, PrTask } from '../plugin/src/protocol.ts'
import {
  buildRun,
  ciOf,
  deploymentRun,
  newFailures,
  prTaskList,
  queueOf,
  remoteOf,
  reviewOf,
  roomPrOf,
  threadsOf,
  type RawPr,
  type RawThread
} from '../plugin/src/lib/devops.ts'

const ORG = 'https://dev.azure.com/example-org'
const ME = 'me-id'

function pr(id: number, over: Partial<RawPr> = {}): RawPr {
  return {
    pullRequestId: id,
    title: `PR ${id}`,
    status: 'active',
    sourceRefName: `refs/heads/feature/${id}`,
    creationDate: new Date(Date.UTC(2026, 10, 1, 0, 0, id % 60)).toISOString(),
    createdBy: { id: ME, displayName: 'Mig' },
    reviewers: [],
    repository: { id: 'r', name: 'Mobilapp', project: { id: 'p', name: 'Mobil app' } },
    ...over
  }
}

const build = (status: string) => ({ status, configuration: { type: { displayName: 'Build' } } })
const thread = (status: string, authors: string[], type = 'text'): RawThread => ({
  status,
  comments: authors.map((id, i) => ({ commentType: i === 0 ? type : 'text', author: { id } }))
})

test('remoteOf reads Azure DevOps remotes over https and ssh', () => {
  assert.deepEqual(remoteOf('https://example-org@dev.azure.com/example-org/Mobil%20app/_git/Mobilapp'), { project: 'Mobil app', repo: 'Mobilapp' })
  assert.deepEqual(remoteOf('git@ssh.dev.azure.com:v3/example-org/Backend/Backend.Api'), { project: 'Backend', repo: 'Backend.Api' })
  assert.equal(remoteOf('https://github.com/x/y.git'), null)
})

test('CI reads only enabled build policies, and a rejection wins', () => {
  assert.equal(ciOf([]), 'none')
  assert.equal(ciOf([{ status: 'rejected', configuration: { type: { displayName: 'Comment requirements' } } }]), 'none')
  assert.equal(ciOf([build('approved'), build('running')]), 'running')
  assert.equal(ciOf([build('running'), build('rejected')]), 'failed')
  assert.equal(ciOf([build('queued')]), 'queued')
  assert.equal(ciOf([build('approved')]), 'ok')
  assert.equal(ciOf([{ status: 'rejected', configuration: { isEnabled: false, type: { displayName: 'Build' } } }]), 'none')
})

test('votes: a rejection or waiting outweighs approvals, and groups are not counted', () => {
  assert.deepEqual(reviewOf([]), { review: 'none', approvals: 0 })
  assert.deepEqual(reviewOf([{ vote: 10 }, { vote: 5 }, { vote: 10, isContainer: true }]), { review: 'approved', approvals: 2 })
  assert.equal(reviewOf([{ vote: 10 }, { vote: -5 }]).review, 'waiting')
  assert.equal(reviewOf([{ vote: -5 }, { vote: -10 }]).review, 'rejected')
})

test('threads: only open ones people wrote; unanswered when the last comment is not yours', () => {
  const threads = [
    thread('active', ['bob']), // waits for me
    thread('active', ['bob', ME]), // I answered
    thread('pending', [ME, 'bob']), // bob answered me
    thread('fixed', ['bob']), // closed
    thread('active', ['system'], 'system'), // a policy or vote message
    { ...thread('active', ['bob']), isDeleted: true }
  ]
  assert.deepEqual(threadsOf(threads, ME), { threads: 3, unanswered: 2 })
})

test('a room PR knows draft, merged and whose it is', () => {
  const draft = roomPrOf(ORG, pr(1, { isDraft: true }), { evals: [build('rejected')], threads: [thread('active', ['bob'])] }, ME)
  assert.equal(draft.status, 'draft')
  assert.equal(draft.ci, 'failed')
  assert.equal(draft.unanswered, 1)
  assert.equal(draft.mine, true)
  assert.equal(draft.url, `${ORG}/Mobil%20app/_git/Mobilapp/pullrequest/1`)
  assert.equal(roomPrOf(ORG, pr(2, { status: 'completed', createdBy: { id: 'bob' } }), null, ME).status, 'completed')
})

test('your queue: red CI first, then reviews you have not voted on, then comments to answer', () => {
  const mineRed = { pr: pr(10), room: roomPrOf(ORG, pr(10), { evals: [build('rejected')], threads: [thread('active', ['bob'])] }, ME) }
  const mineComments = { pr: pr(11), room: roomPrOf(ORG, pr(11), { evals: [], threads: [thread('active', ['bob'])] }, ME) }
  const mineQuiet = { pr: pr(12), room: roomPrOf(ORG, pr(12), { evals: [build('approved')], threads: [] }, ME) }
  const other = { id: 'bob', displayName: 'Bob' }
  const toReview = [
    pr(20, { createdBy: other, reviewers: [{ id: ME, vote: 0 }] }),
    pr(21, { createdBy: other, reviewers: [{ id: ME, vote: 10 }] }), // already voted
    pr(22, { createdBy: other, isDraft: true, reviewers: [{ id: ME, vote: 0 }] }) // draft
  ]
  const tasks = prTaskList(ORG, [mineRed, mineComments, mineQuiet], toReview, ME)
  assert.deepEqual(
    tasks.map((t) => [t.kind, t.prId]),
    [
      ['ci', 10],
      ['review', 20],
      ['comments', 11]
    ]
  )
  assert.equal(tasks[1].author, 'Bob')
})

test('pipeline runs map builds and deployments to one set of states', () => {
  assert.equal(buildRun({ id: 1, status: 'completed', result: 'failed' }).status, 'failed')
  assert.equal(buildRun({ id: 2, status: 'completed', result: 'partiallySucceeded' }).status, 'succeeded')
  assert.equal(buildRun({ id: 3, status: 'notStarted' }).status, 'queued')
  assert.equal(buildRun({ id: 4, status: 'inProgress' }).status, 'running')
  const run = buildRun({ id: 5, status: 'completed', result: 'succeeded', templateParameters: { environment: 'UAT', platform: 'all' }, finishTime: '2026-11-17T10:00:00Z' })
  assert.deepEqual([run.id, run.stage, run.at], ['b5', 'UAT all', Date.parse('2026-11-17T10:00:00Z')])
  const deploy = deploymentRun(ORG, 'Backend', { id: 9, deploymentStatus: 'inProgress', releaseEnvironment: { name: 'Prod' }, release: { id: 7, name: 'Release-241' } })
  assert.deepEqual([deploy.id, deploy.status, deploy.stage, deploy.name], ['d9', 'running', 'Prod', 'Release-241'])
  assert.match(deploy.url, /releaseId=7$/)
})

test('a failed run is announced once, and only when it is new', () => {
  const now = Date.parse('2026-11-17T10:00:00Z')
  const run = (id: string, status: 'failed' | 'running', minutesAgo: number) => ({ ...buildRun({ id: 0 }), id, status, at: now - minutesAgo * 60_000 })
  const prev = new Map([
    ['a', 'running'],
    ['b', 'failed']
  ] as const)
  const failed = newFailures(prev, [run('a', 'failed', 1), run('b', 'failed', 1), run('c', 'failed', 2), run('d', 'failed', 60)], now)
  assert.deepEqual(failed.map((r) => r.id), ['a', 'c'])
})

test('the queue at your desk: permission, questions, your turn, decisions, then PR tasks', () => {
  const agent = (key: string, state: Agent['state'], since: number, outside = false, unseen = false) => ({ key, state, since, outside, unseen }) as Agent
  const task = { kind: 'review', prId: 20 } as PrTask
  const items = queueOf({
    agents: [
      agent('w-old', 'waiting', 1),
      agent('b-new', 'blocked', 5),
      agent('b-old', 'blocked', 2),
      agent('busy', 'working', 0),
      agent('away', 'blocked', 0, true),
      agent('turn-new', 'done', 9, false, true),
      agent('turn-old', 'done', 3, false, true),
      agent('seen', 'done', 0)
    ],
    prTasks: [task],
    orchestrations: [{ runId: 'r', objective: 'x', coordinatorKey: 'boss', workerKeys: [], gates: [{ id: 'g2', question: 'B?', since: 8 }, { id: 'g1', question: 'A?', since: 4 }] }]
  })
  assert.deepEqual(items.map((i) => i.key), ['b-old', 'b-new', 'w-old', 'turn-old', 'turn-new', 'gate:g1', 'gate:g2', 'pr:review:20'])
  const gate = items.find((i) => i.gate)
  assert.equal(gate?.gate ? gate.coordinatorKey : null, 'boss', 'a decision takes you to its coordinator')
})
