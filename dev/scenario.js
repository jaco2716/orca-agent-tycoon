// A made-up office with every state the panel can show, for dev/preview.html.
const MIN = 60_000

export function scenario(now, privacy) {
  const rooms = [
    { id: 'wt-ops', repo: 'Drift', branch: '', label: 'ærinder uden PBI', pbi: null, prUrl: null, focused: false, lastActivityAt: 0, path: '/Users/x/Drift', main: true, ops: true, bot: null, pr: null, git: null, pbiState: null, finished: false, effort: null },
    room('wt-a', 'Mobilapp', 'feature/156437-posthog-tracking-fixes', 156437, true, {
      pr: pr(25388, 'Tracking: ret dobbelte events', 'active', 'none', 'none', 0, 2, 1),
      git: { changed: 3, unpushed: 1, behind: 4, base: 'origin/master' },
      pbiState: 'In Review',
      effort: { ms: 4 * 3600_000 + 20 * MIN, waitMs: 2 * 3600_000 + 5 * MIN, prompts: 37, tokens: 4_200_000, since: now - 3 * 86_400_000 }
    }),
    room('wt-b', 'Mobilapp', 'feature/156508-forside-kort', 156508, false, {
      pr: pr(25596, 'Forside-kortet', 'active', 'none', 'approved', 1, 0, 0),
      git: { changed: 0, unpushed: 0, behind: 0, base: 'origin/master' },
      pbiState: 'In Review'
    }),
    room('wt-c', 'Backend.Api', 'feature/150686-lead-capture', 150686, false, {
      pr: pr(25658, 'Lead-capture', 'active', 'failed', 'waiting', 0, 1, 1),
      git: { changed: 0, unpushed: 2, behind: 12, base: 'origin/master' },
      pbiState: 'In Progress'
    }),
    room('wt-d', 'Mobilapp', 'feature/156010-proactive-token-refresh', 156010, false, {
      pr: pr(25153, 'Forny access-token før udløb', 'completed', 'none', 'approved', 2, 0, 0),
      git: { changed: 0, unpushed: 0, behind: 2, base: 'origin/master' },
      pbiState: 'Done',
      finished: true
    })
  ]
  rooms.push(
    { id: 'bot-mail', repo: 'Bots', branch: '', label: 'App support mail', pbi: null, prUrl: null, focused: false, lastActivityAt: 0, path: '/x/.orca/bots/app-support-mail', main: false, ops: false, bot: 'b1', pr: null, git: null, pbiState: null, finished: false, effort: null },
    { id: 'bot-status', repo: 'Bots', branch: '', label: 'Status', pbi: null, prUrl: null, focused: false, lastActivityAt: 0, path: '/x/.orca/bots/status', main: false, ops: false, bot: 'b2', pr: null, git: null, pbiState: null, finished: false, effort: null }
  )
  const agents = [
    agent('bm', 'bot-mail', 'App support mail', 'working', now - 2 * MIN, { tool: 'Bash', toolInput: 'run-sql.sh', level: 2, calls: 30 }),
    agent('bs', 'bot-status', 'Status', 'done', now - 300 * MIN, { level: 1, calls: 12 }),
    agent('a', 'wt-a', 'Tracking-review', 'working', now - 12 * MIN, { tool: 'Edit', toolInput: 'app/models/ChecklistStore.ts', level: 3, ctx: 0.72, calls: 214, helpers: [helper('h1', 'Explore', 'Grep', 'find alle track()-kald', now - 2 * MIN), helper('h2', 'code-review', null, 'review diff', now - MIN)] }),
    agent('b', 'wt-b', 'Forside-kort', 'blocked', now - 3 * MIN, { tool: 'Bash', toolInput: 'git push origin feature/156508', level: 2, ctx: 0.41, calls: 88 }),
    agent('c', 'wt-c', 'Lead-capture', 'waiting', now - 14 * MIN, { tool: 'AskUserQuestion', level: 1, ctx: 0.23, calls: 31 }),
    agent('d', 'wt-a', 'Jest-rettelser', 'working', now - 4 * MIN, { tool: 'Bash', toolInput: 'yarn test app/models', level: 4, ctx: 0.55, calls: 402 }),
    agent('e', 'wt-b', 'Pushe PR', 'working', now - MIN, { tool: 'Bash', toolInput: 'git push', level: 2, ctx: 0.31, calls: 40 }),
    agent('f', 'wt-c', 'Dokumentation til leads', 'working', now - 6 * MIN, { tool: 'WebFetch', toolInput: 'https://example.com/docs', level: 1, ctx: 0.12, calls: 12 }),
    agent('g', 'wt-a', 'JWT-fornyelse', 'done', now - 5 * MIN, { level: 5, ctx: 0.86, calls: 610, unseen: true }),
    agent('m', 'wt-ops', 'Support-mails', 'done', now - 9 * MIN, { level: 2, ctx: 0.3, calls: 44, unseen: true }),
    agent('h', 'wt-b', 'Prisestimat', 'done', now - 120 * MIN, { level: 6, ctx: 0.4, calls: 1300 }),
    agent('i', 'wt-c', 'Gammel analyse', 'done', now - 30 * 60 * MIN, { level: 7, ctx: 0.9, calls: 2600, updatedAt: now - 30 * 60 * MIN }),
    agent('k', 'wt-a', 'PostHog-tal', 'working', now - 2 * MIN, { tool: 'mcp__posthog__query', level: 1, ctx: 0.2, calls: 9 }),
    agent('l', 'wt-b', 'Planlægning', 'working', now - 2 * MIN, { tool: 'TodoWrite', level: 1, ctx: 0.1, calls: 3 }),
    agent('j', null, 'VS Code-session', 'working', now - 8 * MIN, { tool: 'Bash', toolInput: 'dotnet build', outside: true, level: 2, calls: 50 })
  ]
  const day = new Date(now).toISOString().slice(0, 10)
  const entries = []
  const meta = {}
  for (const a of agents) {
    meta[a.key] = { title: a.title, room: a.roomId ? `${rooms.find((r) => r.id === a.roomId).repo} · ${rooms.find((r) => r.id === a.roomId).label}` : 'Udenfor Orca' }
    entries.push({ k: a.key, s: 'working', t: now - 180 * MIN + a.key.charCodeAt(0) * MIN })
    entries.push({ k: a.key, s: a.state, t: Math.max(a.since, now - 170 * MIN) })
  }
  return {
    at: now,
    rooms,
    agents,
    repos: [
      { id: 'p1', name: 'Backend.Core', path: '/x/Backend.Core' },
      { id: 'p2', name: 'Backend.Api', path: '/x/Backend.Api' },
      { id: 'p3', name: 'Mobilapp', path: '/x/Mobilapp' }
    ],
    robots: [
      { id: 'r1', name: "pr-review-loop (kollegers PR'er)", enabled: true, nextRunAt: now + 25 * MIN, botId: null },
      { id: 'r2', name: 'loop-build', enabled: true, nextRunAt: now + 190 * MIN, botId: null },
      { id: 'r3', name: 'post-approved-loop-prs (Teams)', enabled: false, nextRunAt: null, botId: null },
      { id: 'r4', name: 'Support-mails kl. 10', enabled: true, nextRunAt: now + 22 * 3600_000, botId: 'b1' },
      { id: 'r5', name: 'Ugeoversigt', enabled: true, nextRunAt: now + 70 * 3600_000, botId: 'b2' }
    ],
    settings: { privacy, sound: false, sleepAfterMinutes: 30, ghostAfterHours: 24 },
    stats: { day, toolCalls: 2412, topTools: [{ tool: 'Bash', count: 1100 }, { tool: 'Read', count: 640 }, { tool: 'Edit', count: 380 }], tests: 23, pushes: 4, subagents: 7, maxConcurrent: 6, workingMinutes: 412, blockedCount: 9, tokens: 73_600_000, sentHome: 1 },
    achievements: [
      { id: 'kaffe', title: 'Første kop kaffe', description: 'En agent blev færdig i dag', unlockedAt: now - 60 * MIN },
      { id: 'fuldt-hus', title: 'Fuldt hus', description: '5 agenter arbejdede på samme tid', unlockedAt: now - 20 * MIN },
      { id: 'testpilot', title: 'Testpilot', description: '20 testkørsler på én dag', unlockedAt: now - 5 * MIN },
      { id: 'natteravn', title: 'Natteravn', description: 'En agent arbejdede efter kl. 22', unlockedAt: null }
    ],
    employeeOfDay: 'h',
    problem: null,
    adoProblem: null,
    effort: { 156437: { ms: 4 * 3600_000 + 20 * MIN, waitMs: 2 * 3600_000 + 5 * MIN, prompts: 37, tokens: 4_200_000, since: now - 3 * 86_400_000 } },
    setup: new URLSearchParams(location.search).get('setup') === '1',
    config: {
      adoOrg: 'min-org',
      prProjects: ['Mobil app', 'Backend'],
      backlogProject: 'Mobil app',
      backlogTeam: 'Mobil app Team',
      pipelines: [
        { name: 'App', project: 'Mobil app', builds: [101, 102] },
        { name: 'API', project: 'Backend', release: 7 }
      ],
      opsFolder: '~/Drift',
      opsActions: [
        { label: 'Support-mails', prompt: '/support-mails' },
        { label: 'Deploy til test', prompt: '/deploy | til test' }
      ],
      defaultBase: 'origin/main',
      simRepos: ['Mobilapp'],
      workItemDigits: 4,
      prompts: {
        feature: 'Start på work item {ref}: læs det og dets kommentarer, og lav en plan, før du skriver kode.',
        review: "Review PR {ref}. Gennemgå diffen i to runder, ret ikke kode, og post intet i PR'en, før jeg beder om det.",
        createPr: 'Lav en pull request for denne branch med en kort beskrivelse af ændringen.',
        postPr: 'Skriv en kort besked til reviewerne om PR !{pr}, som jeg kan sende videre.',
        testInSim: 'Test ændringen i simulatoren, og fortæl kort, hvad du så.',
        runTests: 'Kør projektets tests, og fortæl kort, hvad der fejler.',
        fixReview: 'Hent de åbne review-kommentarer på PR !{pr}, og ret dem her.'
      }
    },
    orchestrations: [{ runId: 'run_1', objective: 'Sprint 12', coordinatorKey: 'h', workerKeys: ['a', 'e'], gates: [{ id: 'g1', question: 'Skal forsidekortet bruge det nye vurderings-endpoint?', since: now - 7 * MIN }] }],
    prTasks: [
      { kind: 'ci', prId: 25658, title: 'Lead-capture', repo: 'Backend.Api', url: 'https://dev.azure.com/x/pullrequest/25658', author: 'Alex Andersen', since: now - 86_400_000 },
      { kind: 'review', prId: 25590, title: 'Nye API-requests', repo: 'Api-collections', url: 'https://dev.azure.com/x/pullrequest/25590', author: 'Kim Kollega', since: now - 2 * 86_400_000 },
      { kind: 'comments', prId: 25388, title: 'Tracking: ret dobbelte events', repo: 'Mobilapp', url: 'https://dev.azure.com/x/pullrequest/25388', author: 'Alex Andersen', since: now - 3 * 86_400_000 }
    ],
    pipelines: [
      lane('app', 'App', [run('b1', 'PROD_all_20261112.2', 'PROD all', 'succeeded', now - 3 * 86_400_000), run('b2', 'UAT_all_20261117.1', 'UAT all', 'running', now - 6 * MIN)]),
      lane('api', 'API', [run('d1', 'Release-242', 'Uat', 'failed', now - 4 * MIN), run('d2', 'Release-241', 'Uat', 'succeeded', now - 5 * 86_400_000), run('d3', 'Release-240', 'Prod', 'succeeded', now - 5 * 86_400_000)]),
      lane('core', 'Core', [run('d4', 'Release-1520', 'Prod', 'succeeded', now - 86_400_000)]),
      lane('web', 'Web', [run('d5', 'Release-1125', 'Dev', 'succeeded', now - 2 * 3600_000), run('d6', 'Release-1126', 'Dev', 'queued', now - MIN)])
    ],
    __history: { day, entries, meta },
    __backlog: {
      sprints: [
        { path: 'App\\Sprint 12', name: 'Sprint 12', start: null, end: null, timeFrame: 'future' },
        { path: 'App\\Sprint 11.2', name: 'Sprint 11.2', start: null, end: null, timeFrame: 'current' },
        { path: 'App\\Sprint 11', name: 'Sprint 11', start: null, end: null, timeFrame: 'past' }
      ],
      sprint: 'App\\Sprint 11.2',
      states: ['New', 'Approved', 'Committed', 'In Progress', 'In Review', 'Ready for Test', 'Done', 'Paused'],
      me: 'me@example.com',
      problem: null,
      items: [
        pbi(156437, 'Analytics: ret dobbelt- og fejltracking i PostHog', 'In Progress', 'me@example.com', 'Alex Andersen'),
        pbi(156600, 'Forside: vis status for brugerens sag', 'New', 'me@example.com', 'Alex Andersen'),
        pbi(156508, 'Forside-kortet under Næste aktivitet', 'In Review', 'me@example.com', 'Alex Andersen'),
        pbi(155765, 'API: brugere må kun se egne data', 'In Review', 'kim@example.com', 'Kim Kollega'),
        pbi(156373, 'Opdatér tekster i onboarding', 'Done', 'kim@example.com', 'Kim Kollega'),
        pbi(156612, 'Fejl: dato vises forkert i aktivitetskortet', 'New', null, null, 'Bug')
      ]
    }
  }
}

function room(id, repo, branch, pbi, focused, o = {}) {
  return {
    id, repo, branch, label: `${pbi} · ${branch.replace(/^feature\/\d+-/, '')}`, pbi, prUrl: o.pr?.url ?? null, focused, lastActivityAt: 0,
    path: `/wt/${id}`, main: false, ops: false, bot: null, pr: o.pr ?? null, git: o.git ?? null, pbiState: o.pbiState ?? null, finished: !!o.finished, effort: o.effort ?? null
  }
}

function pr(id, title, status, ci, review, approvals, threads, unanswered) {
  return { id, title, url: `https://dev.azure.com/x/pullrequest/${id}`, status, ci, review, approvals, threads, unanswered, mine: true }
}

function lane(id, name, runs) {
  return { id, name, runs }
}

function run(id, name, stage, status, at) {
  return { id, name, stage, status, at, by: 'Alex Andersen', url: `https://dev.azure.com/x/${id}` }
}

function helper(id, type, tool, description, startedAt) {
  return { id, type, description, background: true, tool, startedAt }
}

function agent(key, roomId, title, state, since, o) {
  return {
    key,
    roomId,
    kind: 'claude',
    title,
    state,
    outcome: null,
    since,
    updatedAt: o.updatedAt ?? since,
    tool: o.tool ?? null,
    toolInput: o.toolInput ?? null,
    prompt: 'ret review-fundene og kør testene',
    lastMessage: 'Alle tests er grønne, og PR-beskrivelsen er opdateret.',
    terminal: o.outside ? null : `term_${key}`,
    sessionId: `s-${key}`,
    pid: 1000,
    live: true,
    outside: !!o.outside,
    unseen: !!o.unseen,
    parentKey: null,
    context: o.ctx ? { used: o.ctx * 200_000, window: 200_000 } : null,
    compactedAt: null,
    helpers: o.helpers ?? [],
    toolCallsToday: o.calls ?? 0,
    level: o.level ?? 1,
    recent: [
      { prompt: 'kør review-loopet på PR 25388', answer: 'Review er færdig: 2 fund, begge rettet og committet lokalt.', at: since - 20 * MIN },
      { prompt: 'ret review-fundene og kør testene', answer: 'Alle tests er grønne, og PR-beskrivelsen er opdateret.', at: since }
    ]
  }
}

function pbi(id, title, state, assignee, assigneeName, type = 'Product Backlog Item') {
  return { id, type, title, state, assignee, assigneeName, tags: '', url: `https://dev.azure.com/x/_workitems/edit/${id}` }
}
