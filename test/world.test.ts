import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applySeen, buildWorld, type PsWorktree, type SessionInfo, type WorldInput } from '../plugin/src/lib/world.ts'
import { DEFAULT_CONFIG } from '../plugin/src/lib/config.ts'
import { emptyTranscript } from '../plugin/src/lib/transcript.ts'

const NOW = Date.parse('2026-11-17T10:00:00')
const HOUR = 3_600_000

function session(over: Partial<SessionInfo>): SessionInfo {
  return {
    pid: 1,
    sessionId: 's1',
    cwd: '/repo',
    name: null,
    status: 'idle',
    entrypoint: 'cli',
    updatedAt: NOW,
    pane: null,
    handle: null,
    workspaceId: null,
    transcript: null,
    helpers: [],
    ...over
  }
}

function input(worktrees: PsWorktree[], sessions: SessionInfo[], over: Partial<WorldInput> = {}): WorldInput {
  return {
    now: NOW,
    worktrees,
    terminals: [],
    sessions,
    robots: [],
    repos: [],
    toolTotals: {},
    hidden: new Map(),
    settings: { privacy: false, sound: false, sleepAfterMinutes: 30, ghostAfterHours: 24 },
    stats: {} as WorldInput['stats'],
    achievements: [],
    problem: null,
    prs: {},
    pbiStates: {},
    prTasks: [],
    pipelines: [],
    adoProblem: null,
    git: {},
    effort: {},
    opsPath: null,
    config: DEFAULT_CONFIG,
    setup: false,
    bots: {},
    orchestrations: [],
    ...over
  }
}

test('a terminal agent gets its session through the pane in the process environment', () => {
  const t = emptyTranscript(NOW)
  t.used = 150_000
  const w = buildWorld(
    input(
      [{ worktreeId: 'wt', repo: 'Mobilapp', branch: 'refs/heads/feature/156437-tracking', path: '/repo', agents: [{ paneKey: 'tab:leaf', state: 'working', hasLivePty: true, updatedAt: NOW }] }],
      [session({ pane: 'tab:leaf', handle: 'term_1', transcript: t })],
      { terminals: [{ handle: 'term_1', tabId: 'tab', leafId: 'leaf' }] }
    )
  )
  assert.equal(w.agents.length, 1)
  assert.equal(w.agents[0].sessionId, 's1')
  assert.equal(w.agents[0].terminal, 'term_1')
  assert.deepEqual(w.agents[0].context, { used: 150_000, window: 200_000 })
  assert.deepEqual(w.rooms.map((r) => [r.label, r.pbi]), [['156437 · tracking', 156437]])
})

test('an old finished chat in the same folder does not take the live chat its session', () => {
  const w = buildWorld(
    input(
      [
        {
          worktreeId: 'wt',
          path: '/repo',
          agents: [
            { paneKey: 'old', state: 'done', updatedAt: NOW - 18 * HOUR, conversationName: 'Gammel chat' },
            { paneKey: 'live', state: 'working', structuredHostOwned: true, updatedAt: NOW, conversationName: 'Ny chat' }
          ]
        }
      ],
      [session({ entrypoint: 'orca', status: 'busy' })]
    )
  )
  assert.deepEqual(w.agents.map((a) => [a.key, a.sessionId, a.live]), [['live', 's1', true]])
})

test('two chats in one folder without a title match are not shown twice', () => {
  const w = buildWorld(
    input(
      [
        {
          worktreeId: 'wt',
          path: '/repo',
          agents: [
            { paneKey: 'c1', state: 'working', structuredHostOwned: true, updatedAt: NOW, conversationName: 'En' },
            { paneKey: 'c2', state: 'done', structuredHostOwned: true, updatedAt: NOW, conversationName: 'To' }
          ]
        }
      ],
      [session({ pid: 1, sessionId: 's1', entrypoint: 'orca' }), session({ pid: 2, sessionId: 's2', entrypoint: 'orca' })]
    )
  )
  assert.deepEqual(w.agents.map((a) => a.key), ['c1', 'c2'])
  assert.equal(w.agents.some((a) => a.outside), false)
})

test('stale agents and agents sent home leave the office; one sent home comes back when it works again', () => {
  const w = buildWorld(
    input(
      [
        {
          worktreeId: 'wt',
          path: '/repo',
          agents: [
            { paneKey: 'stale', state: 'done', updatedAt: NOW - 3 * HOUR },
            { paneKey: 'hidden', state: 'done', structuredHostOwned: true, updatedAt: NOW - HOUR },
            { paneKey: 'woke', state: 'working', structuredHostOwned: true, updatedAt: NOW, stateStartedAt: NOW },
            { paneKey: 'recent', state: 'done', updatedAt: NOW - HOUR }
          ]
        }
      ],
      [],
      // Both chats were sent home ten minutes ago; then someone wrote in "woke".
      { hidden: new Map([['hidden', NOW - 600_000], ['woke', NOW - 600_000]]) }
    )
  )
  assert.deepEqual(w.agents.map((a) => a.key), ['woke', 'recent'])
})

test('sessions Orca does not list sit in their Orca room, or outside Orca', () => {
  const w = buildWorld(
    input(
      [{ worktreeId: 'wt', repo: 'Repo', branch: 'master', path: '/repo', agents: [] }],
      [
        session({ pid: 2, sessionId: 's2', pane: 'p2', workspaceId: 'wt', status: 'busy' }),
        session({ pid: 3, sessionId: 's3', cwd: '/elsewhere' })
      ]
    )
  )
  const byKey = Object.fromEntries(w.agents.map((a) => [a.key, a]))
  assert.equal(byKey.p2.roomId, 'wt')
  assert.equal(byKey.p2.state, 'working')
  assert.equal(byKey['pid:3'].outside, true)
  assert.equal(byKey['pid:3'].roomId, null)
  assert.deepEqual(w.rooms.map((r) => r.id), ['wt'])
})

test('a finished worktree stays on the floor for cleanup; the repo checkout itself never finishes', () => {
  const pr = { id: 1, title: 'x', url: 'https://dev.azure.com/x', status: 'completed', ci: 'none', review: 'none', approvals: 0, threads: 0, unanswered: 0, mine: true } as const
  const git = { changed: 0, unpushed: 0, behind: 3, base: 'origin/master' }
  const w = buildWorld(
    input(
      [
        { worktreeId: 'merged', repo: 'Mobilapp', branch: 'refs/heads/feature/156010-token', path: '/wt/merged', isMainWorktree: false, agents: [] },
        { worktreeId: 'done', repo: 'Mobilapp', branch: 'refs/heads/feature/156437-x', path: '/wt/done', isMainWorktree: false, agents: [] },
        { worktreeId: 'main', repo: 'Backend', branch: 'refs/heads/feature/154445-y', path: '/repo', isMainWorktree: true, agents: [] },
        { worktreeId: 'idle', repo: 'Mobilapp', branch: 'refs/heads/feature/156600-z', path: '/wt/idle', isMainWorktree: false, agents: [] }
      ],
      [],
      {
        prs: { merged: pr },
        pbiStates: { '156437': 'Done', '154445': 'Done', '156600': 'In Progress' },
        git: { '/wt/merged': git },
        effort: { '156010': { ms: 60_000, waitMs: 0, prompts: 0, tokens: 5, since: NOW } }
      }
    )
  )
  assert.deepEqual(w.rooms.map((r) => [r.id, r.finished]), [['merged', true], ['done', true]])
  const merged = w.rooms.find((r) => r.id === 'merged')!
  assert.equal(merged.prUrl, pr.url)
  assert.deepEqual(merged.git, git)
  assert.equal(merged.effort?.tokens, 5)
  assert.equal(w.rooms.find((r) => r.id === 'done')!.pbiState, 'Done')
})

test('a PBI is the number in a branch, with at least the configured digits, so a shorter PR number is not', () => {
  const room = (branch: string, workItemDigits = 4) =>
    buildWorld(input([{ worktreeId: 'w', repo: 'R', branch: `refs/heads/${branch}`, path: '/w', isActive: true, agents: [] }], [], { config: { ...DEFAULT_CONFIG, workItemDigits } })).rooms[0]
  assert.equal(room('feature/156437-posthog-tracking-fixes').pbi, 156437)
  assert.equal(room('feature/156437-posthog-tracking-fixes').label, '156437 · posthog-tracking-fixes')
  assert.equal(room('feature/4711-login').pbi, 4711)
  assert.equal(room('pullrequest/25845', 6).pbi, null, 'with 6-digit work items, a 5-digit PR is not a PBI')
  assert.equal(room('feature/156437-x', 6).pbi, 156437)
  assert.equal(room('pr-25390').pbi, null)
})

test('the ops room is always on the floor, first, and has no git or PBI', () => {
  const w = buildWorld(
    input(
      [
        { worktreeId: 'app', repo: 'Mobilapp', branch: 'refs/heads/feature/156437-x', path: '/wt/app', agents: [{ paneKey: 'p', state: 'working', hasLivePty: true, updatedAt: NOW }] },
        { worktreeId: 'drift', repo: 'Drift', branch: '', path: '/x/Drift', agents: [] }
      ],
      [],
      { opsPath: '/x/Drift' }
    )
  )
  assert.deepEqual(w.rooms.map((r) => [r.id, r.ops]), [['drift', true], ['app', false]])
})

test('your turn: finished and not seen since; the open workspace counts as seen', () => {
  const done = (paneKey: string, since: number) => ({ paneKey, state: 'done', hasLivePty: true, updatedAt: since, stateStartedAt: since })
  const w = buildWorld(
    input(
      [
        { worktreeId: 'open', repo: 'R', branch: 'refs/heads/a', path: '/a', isActive: true, agents: [done('here', NOW - 60_000)] },
        { worktreeId: 'other', repo: 'R', branch: 'refs/heads/b', path: '/b', agents: [done('fresh', NOW - 60_000), done('looked', NOW - 60_000), done('old', NOW - 30 * HOUR)] }
      ],
      []
    )
  )
  const seen: Record<string, number> = { looked: NOW - 30_000 }
  applySeen(w, seen, NOW)
  const unseen = Object.fromEntries(w.agents.map((a) => [a.key, a.unseen]))
  assert.deepEqual(unseen, { here: false, fresh: true, looked: false, old: false }, 'a ghost is past caring')
  assert.equal(seen.here, NOW, 'the open workspace marks its agents as seen')
  // It works again and finishes later than you looked: your turn again.
  w.agents.find((a) => a.key === 'looked')!.since = NOW - 10_000
  applySeen(w, seen, NOW)
  assert.equal(w.agents.find((a) => a.key === 'looked')!.unseen, true)
})

test('an Orca bot workspace is marked with its id, is always shown, and its runs are never your turn', () => {
  const done = { paneKey: 'b', state: 'done', hasLivePty: true, updatedAt: NOW - 60_000, stateStartedAt: NOW - 60_000 }
  const w = buildWorld(
    input(
      [
        { worktreeId: 'folder:1', repo: 'Bots', displayName: 'App support mail', branch: '', path: '/x/.orca/bots/app-support-mail', agents: [done] },
        { worktreeId: 'folder:2', repo: 'Bots', displayName: 'Status', branch: '', path: '/x/.orca/bots/status', agents: [] }
      ],
      [],
      { bots: { '/x/.orca/bots/app-support-mail': 'b1', '/x/.orca/bots/status': 'b2' } }
    )
  )
  assert.deepEqual(w.rooms.map((r) => [r.label, r.bot]), [['App support mail', 'b1'], ['Status', 'b2']])
  applySeen(w, {}, NOW)
  assert.equal(w.agents[0].unseen, false)
})

test('Esc on a question: Orca still says working, but Claude Code says idle, so the agent is done and not your turn', () => {
  const t = emptyTranscript(NOW)
  t.lastTool = 'AskUserQuestion'
  const row = { paneKey: 'p', state: 'working', hasLivePty: true, updatedAt: NOW - 200_000, stateStartedAt: NOW - 200_000 }
  const at = (status: string, idleFor: number) =>
    buildWorld(input([{ worktreeId: 'wt', repo: 'R', branch: 'refs/heads/b', path: '/w', agents: [row] }], [session({ pane: 'p', status, updatedAt: NOW - idleFor, transcript: t })])).agents[0]
  const stopped = at('idle', 200_500)
  assert.equal(stopped.state, 'done')
  assert.equal(stopped.outcome, 'interruption')
  assert.equal(stopped.since, NOW - 200_500)
  const w = buildWorld(input([{ worktreeId: 'wt', repo: 'R', branch: 'refs/heads/b', path: '/w', agents: [row] }], [session({ pane: 'p', status: 'idle', updatedAt: NOW - 200_500, transcript: t })]))
  applySeen(w, {}, NOW)
  assert.equal(w.agents[0].unseen, false, 'you stopped it yourself')
  assert.equal(at('idle', 2_000).state, 'working', 'a moment of idle is a race, not a stop')
  assert.equal(at('busy', 200_500).state, 'working')
})
