// The HTML around the canvas: toolbar, detail card, timeline, statistics and toasts. Styled with
// Orca's theme variables so it follows light and dark mode. All text from sessions is escaped.
import type { Agent, Backlog, DayHistory, Effort, PipelineLane, PipelineRun, RepoInfo, Room, RoomPr, Robot, World } from '../protocol.ts'
import { byPerson, filterItems, stateCounts } from '../lib/backlog.ts'
import { queueOf, TASK_LABEL } from '../lib/devops.ts'
import { segmentsByKey } from '../lib/history.ts'
import { opsToText, pipelinesToText, type KontorConfig } from '../lib/config.ts'
import { canTakeTask, QUICK_LABEL, quickActions, type RoomKind } from '../lib/rooms.ts'
import { ago, duration } from '../lib/text.ts'
import { ACTIVITY_LABEL, activityOf } from '../lib/tools.ts'

export const pbiUrl = (org: string, id: number) => `https://dev.azure.com/${encodeURIComponent(org)}/_workitems/edit/${id}`

export const CSS = `
:root{color-scheme:light dark;scrollbar-gutter:stable}
body{margin:0;background:var(--orca-background,#fff);color:var(--orca-foreground,#171717);font:12px/1.4 system-ui,-apple-system,sans-serif}
#bar{position:sticky;top:0;z-index:5;display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;padding:6px 8px;background:var(--orca-background,#fff);border-bottom:1px solid var(--orca-border,#e5e5e5)}
#counts{display:flex;flex-wrap:wrap;gap:2px 8px;margin-right:auto;font-size:12px;color:var(--orca-muted-foreground,#71717a)}
#counts b{font-weight:700}
#menu{position:absolute;top:100%;right:8px;z-index:7;display:flex;flex-direction:column;gap:4px;padding:6px;border-radius:var(--orca-radius,6px);background:var(--orca-popover,#fff);border:1px solid var(--orca-border,#e5e5e5);box-shadow:0 4px 14px rgba(0,0,0,.15)}
.c-work{color:#2e9d48}.c-block{color:#d64545}.c-wait{color:#c88a00}.c-help{color:#1f9e90}
button{font:inherit;font-size:11px;padding:3px 8px;border-radius:var(--orca-radius,6px);border:1px solid var(--orca-border,#e5e5e5);background:var(--orca-secondary,#f4f4f5);color:var(--orca-secondary-foreground,#18181b);cursor:pointer}
button:hover{background:var(--orca-accent,#e4e4e7);color:var(--orca-accent-foreground,#18181b)}
button.on{background:var(--orca-primary,#18181b);color:var(--orca-primary-foreground,#fff)}
button.danger{border-color:var(--orca-destructive,#d64545);color:var(--orca-destructive,#d64545)}
button:disabled{opacity:.5;cursor:default}
#problem{display:none;padding:6px 8px;background:var(--orca-destructive,#d64545);color:var(--orca-destructive-foreground,#fff)}
#drawer{display:none;max-height:55vh;overflow:auto;padding:8px;border-bottom:1px solid var(--orca-border,#e5e5e5);background:var(--orca-card,#fff);color:var(--orca-card-foreground,#171717)}
#stage{position:relative;line-height:0}
#stage canvas{display:block;image-rendering:pixelated}
.seg{display:flex;flex-wrap:wrap;gap:4px;margin:8px 0 2px}
.form label{display:block;margin-top:6px;font-size:11px;color:var(--orca-muted-foreground,#71717a)}
.form input,.form select{display:block;width:100%;box-sizing:border-box;margin-top:2px;font:inherit;font-size:12px;padding:4px 6px;border-radius:var(--orca-radius,6px);border:1px solid var(--orca-input,#d4d4d8);background:var(--orca-background,#fff);color:var(--orca-foreground,#171717)}
#card{display:none;max-height:75vh;overflow:auto;position:sticky;bottom:0;z-index:6;margin:0;padding:10px 12px 12px;background:var(--orca-card,#fff);color:var(--orca-card-foreground,#171717);border-top:1px solid var(--orca-border,#e5e5e5);box-shadow:0 -4px 16px rgba(0,0,0,.12)}
#card h3{margin:0 24px 2px 0;font-size:13px}
#card .x{position:absolute;top:6px;right:8px;border:0;background:none;font-size:15px;padding:0 4px}
.muted{color:var(--orca-muted-foreground,#71717a)}
.rows{display:grid;grid-template-columns:max-content 1fr;gap:2px 10px;margin:6px 0 8px}
.rows span:nth-child(odd){color:var(--orca-muted-foreground,#71717a)}
.btns{display:flex;flex-wrap:wrap;gap:6px}
textarea{width:100%;box-sizing:border-box;min-height:44px;margin:4px 0 6px;font:inherit;padding:4px 6px;border-radius:var(--orca-radius,6px);border:1px solid var(--orca-input,#d4d4d8);background:var(--orca-background,#fff);color:var(--orca-foreground,#171717)}
#toasts{position:fixed;top:44px;right:8px;z-index:9;display:flex;flex-direction:column;gap:6px;max-width:min(320px,80vw)}
.toast{padding:7px 10px;border-radius:var(--orca-radius,6px);background:var(--orca-popover,#fff);color:var(--orca-popover-foreground,#171717);border:1px solid var(--orca-border,#e5e5e5);box-shadow:0 4px 14px rgba(0,0,0,.15);white-space:pre-wrap}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:6px;margin:6px 0}
.stat{padding:6px 8px;border-radius:var(--orca-radius,6px);background:var(--orca-muted,#f4f4f5)}
.stat b{display:block;font-size:15px}
.ach{padding:6px 8px;border-radius:var(--orca-radius,6px);border:1px solid var(--orca-border,#e5e5e5)}
.ach.locked{opacity:.45}
.tl-row{display:grid;grid-template-columns:minmax(80px,30%) 1fr;gap:6px;align-items:center;margin:2px 0}
.tl-row .lbl{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.tl-bar{position:relative;height:9px;border-radius:2px;background:var(--orca-muted,#f4f4f5);overflow:hidden}
.tl-bar i{position:absolute;top:0;bottom:0}
.s-working{background:#43a047}.s-blocked{background:#e53935}.s-waiting{background:#f5a623}.s-done{background:#90a4ae}
.cursor{position:absolute;top:0;bottom:0;width:1px;background:var(--orca-foreground,#171717)}
h4{margin:8px 0 2px;font-size:12px}
.bl-head{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:6px}
.bl-head select{font:inherit;font-size:12px;padding:3px 6px;border-radius:var(--orca-radius,6px);border:1px solid var(--orca-input,#d4d4d8);background:var(--orca-background,#fff);color:var(--orca-foreground,#171717);max-width:100%}
.chips{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 8px}
.chips button{opacity:.55}
.chips button.on{opacity:1}
.pbi{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:6px 0;border-top:1px solid var(--orca-border,#e5e5e5)}
.pbi-main{min-width:0;flex:1}
.pbi-title{overflow:hidden;text-overflow:ellipsis}
.pbi-act{display:flex;gap:4px;flex-shrink:0}
.problem-inline{padding:6px 8px;margin-bottom:6px;border-radius:var(--orca-radius,6px);background:var(--orca-destructive,#d64545);color:var(--orca-destructive-foreground,#fff)}
.c-pr{color:#1e63d6}
.ex{margin:4px 0;padding:2px 0 2px 8px;border-left:2px solid var(--orca-border,#e5e5e5)}
.ex .q{font-weight:600}
.task{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:4px 0;border-top:1px solid var(--orca-border,#e5e5e5)}
.task>span{min-width:0}
.task button{flex-shrink:0}
.run-failed{color:#d64545}.run-succeeded{color:#2e9d48}.run-running{color:#c88a00}
`

export const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const STATE: Record<Agent['state'], string> = {
  working: 'Arbejder',
  blocked: 'Venter på din tilladelse',
  waiting: 'Venter på dit svar',
  done: 'Færdig'
}

/** The title to show; privacy mode swaps it for the room and a number. */
export function titleOf(a: Agent, world: World, privacy: boolean): string {
  if (!privacy) return a.title
  const room = world.rooms.find((r) => r.id === a.roomId)
  const peers = world.agents.filter((b) => b.roomId === a.roomId && b.outside === a.outside)
  const n = peers.findIndex((b) => b.key === a.key) + 1
  return a.outside ? `Udenfor Orca · ${n}` : `${room?.repo ?? 'Agent'} · agent ${n}`
}

export function roomTitle(r: Room): string {
  return `${r.repo} · ${r.label}`
}

/** The toolbar's counts, in words, and only those above zero. */
export function counts(world: World): string {
  const n = (s: Agent['state']) => world.agents.filter((a) => a.state === s).length
  const gates = world.orchestrations.reduce((sum, o) => sum + o.gates.length, 0)
  const parts: [number, string, string, string][] = [
    [n('working'), 'c-work', 'arbejder', 'Agenter, der arbejder'],
    [world.agents.filter((a) => a.unseen).length, 'c-wait', 'din tur', 'Færdige agenter, hvis svar du ikke har set'],
    [n('blocked'), 'c-block', 'tilladelse', 'Venter på din tilladelse'],
    [n('waiting'), 'c-wait', 'spørger', 'Venter på dit svar'],
    [gates, 'c-wait', gates === 1 ? 'beslutning' : 'beslutninger', 'Beslutninger, en ordstyrer venter på'],
    [world.agents.reduce((sum, a) => sum + a.helpers.length, 0), 'c-help', 'hjælpere', 'Subagenter i gang'],
    [world.prTasks.length, 'c-pr', 'PR', "PR'er, der venter på dig (se din skranke)"]
  ]
  const shown = parts.filter(([count]) => count > 0).map(([count, cls, word, title]) => `<span title="${esc(title)}"><b class="${cls}">${count}</b> ${word}</span>`)
  return (
    (shown.join('') || '<span>Stille på diskoteket</span>') +
    (world.settings.privacy ? '<span title="Privat-tilstand er slået til">Privat</span>' : '') +
    (world.adoProblem ? `<span title="${esc(world.adoProblem)}">ADO ⚠</span>` : '')
  )
}

/** "4,2 mio.", "830k" or "512". */
export function tokensText(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace('.', ',')} mio.`
  return n >= 1e4 ? `${Math.round(n / 1e3)}k` : String(n)
}

function effortText(e: Effort): string {
  const since = new Date(e.since).toLocaleDateString('da-DK', { day: 'numeric', month: 'numeric' })
  return (
    `${esc(duration(e.ms))} agentarbejde · ${e.prompts} ${e.prompts === 1 ? 'prompt' : 'prompts'}<br>` +
    `${esc(duration(e.waitMs))} ventede på dig · ${esc(tokensText(e.tokens))} nye tokens<br><span class="muted">siden ${esc(since)}</span>`
  )
}

const PR_STATUS: Record<RoomPr['status'], string> = { active: 'aktiv', draft: 'kladde', completed: 'merget', abandoned: 'opgivet' }
const CI_TEXT: Record<RoomPr['ci'], string> = { ok: 'CI grøn', failed: 'CI rød', running: 'CI kører', queued: 'CI i kø', none: '' }
const REVIEW_TEXT: Record<RoomPr['review'], string> = {
  approved: 'godkendt',
  waiting: 'venter på forfatteren',
  rejected: 'afvist',
  none: 'ingen stemmer'
}

function prText(pr: RoomPr): string {
  const votes = pr.review === 'approved' ? `${pr.approvals} godkendt` : REVIEW_TEXT[pr.review]
  const threads = pr.threads ? `${pr.threads} ${pr.threads === 1 ? 'åben tråd' : 'åbne tråde'}${pr.unanswered ? ` (${pr.unanswered} venter på dig)` : ''}` : ''
  return [PR_STATUS[pr.status], CI_TEXT[pr.ci], pr.status === 'completed' ? '' : votes, threads].filter(Boolean).join(' · ')
}

function gitText(r: Room): string | null {
  const g = r.git
  if (!g) return null
  const work = [
    g.changed ? `${g.changed} ${g.changed === 1 ? 'fil' : 'filer'} ikke committet` : '',
    g.unpushed ? `${g.unpushed} ${g.unpushed === 1 ? 'commit' : 'commits'} ikke pushet` : ''
  ].filter(Boolean)
  const behind = g.behind ? `${g.behind} bag ${g.base}` : g.behind === 0 ? `${g.base} er med` : ''
  return [work.length ? work.join(' · ') : 'Alt er committet og pushet', behind].filter(Boolean).join(' · ')
}

/** Buttons with a fixed task: for the agent itself (`toAgent`), or for a new Claude in the room. */
function quickHtml(r: Room | undefined, simRepos: readonly string[], heading = 'Ny Claude i rummet', toAgent = false): string {
  const actions = r ? quickActions(r, simRepos) : []
  if (!actions.length) return ''
  const how = toAgent ? ' data-to-agent="1" title="Skriver opgaven i agentens terminal"' : ' title="Starter en ny Claude i rummet med opgaven"'
  return (
    `<h4>${esc(heading)}</h4><div class="btns">` +
    actions.map((q) => `<button data-quick="${q}"${how}>${esc(QUICK_LABEL[q])}</button>`).join('') +
    `</div>`
  )
}

/** One row: the counts, four buttons and ⋯ for the settings you rarely touch. */
export function toolbar(privacy: boolean, sound: boolean, drawer: string | null, inEditor: boolean, replaying: boolean, menu: boolean): string {
  const on = (b: boolean) => (b ? ' class="on"' : '')
  return (
    `<span id="counts"></span>` +
    `<button data-act="next" title="Hop til den, der har ventet længst på dig (tast n)">Næste</button>` +
    `<button data-act="newRoom" title="Opret et nyt rum: et worktree med en Claude i">+ Rum</button>` +
    `<button data-act="backlog"${on(drawer === 'backlog')} title="Sprintets PBI'er fra Azure DevOps">PBI'er</button>` +
    `<button data-act="day"${on(drawer === 'day' || replaying)} title="Tidslinje, statistik og standup">Dagen</button>` +
    `<button data-act="menu"${on(menu)} aria-haspopup="menu" aria-expanded="${menu}" title="Privat, lyd og fane">⋯</button>` +
    (menu
      ? `<div id="menu" role="menu">` +
        `<button data-act="privacy"${on(privacy)} role="menuitemcheckbox" aria-checked="${privacy}" title="Skjul titler, prompts og svar, før du deler skærm">Privat</button>` +
        `<button data-act="sound"${on(sound)} role="menuitemcheckbox" aria-checked="${sound}">Lyd</button>` +
        (inEditor ? '' : `<button data-act="fullscreen" role="menuitem" title="Åbn diskoteket som en stor fane">Fane</button>`) +
        `<button data-act="setup" role="menuitem" title="Azure DevOps, pipelines og driftsrummet">Opsætning</button>` +
        `</div>`
      : '')
  )
}

const rows = (pairs: [string, string | null | undefined][]) =>
  `<div class="rows">${pairs.filter(([, v]) => v != null && v !== '').map(([k, v]) => `<span>${esc(k)}</span><span>${v}</span>`).join('')}</div>`

export function agentCard(a: Agent, world: World, privacy: boolean, now: number, ghost: boolean, confirmHome: boolean): string {
  const room = world.rooms.find((r) => r.id === a.roomId)
  const hide = (s: string | null) => (privacy ? (s ? '<span class="muted">skjult</span>' : null) : s ? esc(s) : null)
  const activity = a.state === 'working' ? ACTIVITY_LABEL[activityOf(a.tool, a.toolInput)] : null
  const tool = a.tool ? `${esc(a.tool)}${activity ? ` <span class="muted">(${esc(activity)})</span>` : ''}` : null
  const ctx = a.context ? `${Math.round((100 * a.context.used) / a.context.window)} % af ${Math.round(a.context.window / 1000)}k` : null
  const compacted = a.compactedAt ? `komprimeret for ${duration(now - a.compactedAt)} siden` : null
  const helpers = a.helpers.length
    ? a.helpers.map((h) => `${esc(h.type)}${privacy ? '' : `: ${esc(h.description)}`}`).join('<br>')
    : null
  const state = ghost ? 'Spøgelse (inaktiv længe)' : STATE[a.state] + (a.outcome === 'failure' ? ' (fejlede)' : '') + (a.unseen ? ' · din tur' : '')
  const run = world.orchestrations.find((o) => o.coordinatorKey === a.key || o.workerKeys.includes(a.key))
  const team = run
    ? run.coordinatorKey === a.key
      ? `Ordstyrer${privacy ? '' : `: ${esc(run.objective)}`} <span class="muted">· ${run.workerKeys.length} arbejdere${run.gates.length ? ` · ${run.gates.length} beslutninger venter` : ''}</span>`
      : `Arbejder for ordstyreren${privacy ? '' : `: ${esc(run.objective)}`}`
    : null
  const where = a.outside ? 'Udenfor Orca' : room ? roomTitle(room) : ''
  const buttons: string[] = []
  if (!a.outside) buttons.push(`<button data-act="focus">Gå til ${a.terminal ? 'terminal' : 'workspace'}</button>`)
  if (a.roomId && !a.outside) buttons.push(`<button data-act="openRoom">Åbn workspace</button>`)
  if (a.sessionId) buttons.push(`<button data-act="copyResume">Kopiér resume</button>`)
  const closes = !!a.terminal && a.live
  if (!a.outside && (ghost || a.state === 'done'))
    buttons.push(
      confirmHome
        ? `<button data-act="sendHomeYes" class="danger">${closes ? 'Ja, luk terminalen' : 'Ja, fjern fra diskoteket'}</button>`
        : `<button data-act="sendHome">Send hjem</button>`
    )
  // "Hvor kom vi til?": the last exchanges replace the single last prompt and answer.
  const recent = a.recent.length ? a.recent : null
  const exchanges =
    recent && !privacy
      ? `<h4>Hvor kom vi til?</h4>` +
        recent
          .map((e) => `<div class="ex"><div class="q">${esc(e.prompt)}</div>${e.answer ? `<div class="muted">${esc(e.answer)}</div>` : ''}</div>`)
          .join('')
      : ''
  return (
    `<button class="x" data-act="close" title="Luk">×</button><h3>${esc(titleOf(a, world, privacy))}</h3><div class="muted">${esc(where)}</div>` +
    rows([
      ['Tilstand', `${esc(state)} <span class="muted">i ${esc(duration(now - a.since))}</span>`],
      ['Hold', team],
      ['Værktøj', tool],
      ['Input', a.toolInput ? hide(a.toolInput) : null],
      ['Sidste prompt', recent && !privacy ? null : hide(a.prompt)],
      ['Sidste svar', recent && !privacy ? null : hide(a.lastMessage)],
      ['Kontekst', ctx ? esc([ctx, compacted].filter(Boolean).join(', ')) : null],
      ['Subagenter', helpers],
      ['Kald i dag', a.toolCallsToday ? `${a.toolCallsToday} <span class="muted">· level ${a.level}</span>` : null]
    ]) +
    exchanges +
    (confirmHome
      ? `<p class="muted">${
          closes
            ? 'Terminalen lukkes, og Claude-sessionen stopper. Du kan genoptage den med resume.'
            : 'Orca Agent Tycoon kan ikke lukke en Orca-chat (eller en session, der er stoppet), så den bliver i Orca. Den forsvinder fra diskoteket og kommer igen, når den arbejder igen, fx når du skriver i den.'
        }</p>`
      : '') +
    `<div class="btns">${buttons.join('')}</div>` +
    (a.outside ? '' : canTakeTask(a) ? quickHtml(room, world.config.simRepos, 'Giv agenten en opgave', true) : quickHtml(room, world.config.simRepos))
  )
}

export function helperCard(h: Agent['helpers'][number], parent: Agent | undefined, world: World, privacy: boolean, now: number): string {
  return (
    `<button class="x" data-act="close" title="Luk">×</button><h3>${esc(h.type)}-hjælper</h3>` +
    `<div class="muted">Subagent for ${esc(parent ? titleOf(parent, world, privacy) : 'en agent')}${h.background ? ' · i baggrunden' : ''}</div>` +
    rows([
      ['Opgave', privacy ? '<span class="muted">skjult</span>' : esc(h.description)],
      ['Værktøj', h.tool ? esc(h.tool) : null],
      ['Startet', `for ${esc(duration(now - h.startedAt))} siden`]
    ]) +
    `<div class="btns"><button data-act="parent">Vis forælder</button></div>`
  )
}

export function roomCard(r: Room, agents: number, prompt: string, confirmCleanup: boolean, privacy: boolean, config: KontorConfig): string {
  const links = [
    r.pbi && config.adoOrg ? `<button data-act="pbi">Åbn PBI ${r.pbi} i ADO</button>` : '',
    r.prUrl ? `<button data-act="pr">Åbn PR</button>` : ''
  ].join('')
  const pr = r.pr
  const cleanup = r.finished
    ? `<h4>Færdigt rum</h4><p class="muted">${pr?.status === 'completed' ? `PR !${pr.id} er merget.` : `PBI'en er ${esc(r.pbiState ?? 'Done')}.`} ` +
      `<i>Ryd op</i> fjerner worktreet og branchen (Orca sletter kun branchen, når den kan se, at den er merget). ` +
      `Orca Agent Tycoon nægter, hvis noget ikke er committet eller pushet, eller hvis en agent stadig arbejder.</p>` +
      `<div class="btns">${confirmCleanup ? `<button data-act="cleanupYes" class="danger">Ja, fjern worktree og branch</button>` : `<button data-act="cleanup">Ryd op</button>`}</div>`
    : ''
  return (
    `<button class="x" data-act="close" title="Luk">×</button><h3>${esc(roomTitle(r))}</h3><div class="muted">${esc(r.branch)}${r.focused ? ' · det aktive workspace' : ''}</div>` +
    (r.ops ? `<p class="muted">Til ærinder, der ikke hører til en PBI. Mappen er ${esc(r.path ?? '')}.</p>` : '') +
    rows([
      ['Agenter', String(agents)],
      ['PBI', r.pbiState ? esc(r.pbiState) : null],
      ['PR', pr ? `!${pr.id}${privacy ? '' : ` ${esc(pr.title)}`}<br><span class="muted">${esc(prText(pr))}</span>` : null],
      ['Git', r.ops ? null : esc(gitText(r))],
      ['Indsats', r.effort ? effortText(r.effort) : null]
    ]) +
    `<div class="btns"><button data-act="openRoom">Åbn workspace</button>${links}</div>` +
    cleanup +
    newClaude(r, prompt, true, config)
  )
}

/** The + beside a room's name: the same as the room card's "Ny Claude i rummet". */
export function hireCard(r: Room, prompt: string, config: KontorConfig): string {
  return `<button class="x" data-act="close" title="Luk">×</button><h3>Ny Claude i rummet</h3><div class="muted">${esc(roomTitle(r))}</div>` + newClaude(r, prompt, false, config)
}

/** What the person has typed in the "Nyt rum" card; kept while the card re-renders. */
export interface NewRoomForm {
  kind: RoomKind
  repoId: string
  ref: string
  name: string
  base: string
  prompt: string
  nameEdited: boolean
  promptEdited: boolean
}

export function newRoomCard(f: NewRoomForm, repos: readonly RepoInfo[], defaultBase: string): string {
  const kinds: [RoomKind, string][] = [
    ['feature', 'Ny feature'],
    ['review', 'Review af PR'],
    ['other', 'Andet']
  ]
  const ref =
    f.kind === 'other'
      ? ''
      : `<label>${f.kind === 'feature' ? 'PBI-link eller nummer' : 'PR-link eller nummer'}<input id="nr-ref" value="${esc(f.ref)}" placeholder="${
          f.kind === 'feature' ? 'fx 156600 eller linket til PBI\'en' : 'fx 25596 eller linket til PR\'en'
        }"></label>`
  return (
    `<button class="x" data-act="close" title="Luk">×</button><h3>Nyt rum</h3>` +
    `<div class="muted">Opretter et nyt worktree i Orca og starter en Claude i det. Orcas setup-hook gør mappen klar.</div>` +
    `<div class="seg">${kinds.map(([k, label]) => `<button data-kind="${k}"${k === f.kind ? ' class="on"' : ''}>${label}</button>`).join('')}</div>` +
    `<div class="form">` +
    `<label>Repo<select id="nr-repo">${repos.map((r) => `<option value="${esc(r.id)}"${r.id === f.repoId ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>` +
    ref +
    `<label>Navn på worktree<input id="nr-name" value="${esc(f.name)}" placeholder="fx 156600-ny-feature"></label>` +
    `<label>Startpunkt<input id="nr-base" value="${esc(f.base)}" placeholder="${esc(defaultBase)}"></label>` +
    `<label>Første besked til Claude<textarea id="nr-prompt" rows="4" placeholder="Valgfri">${esc(f.prompt)}</textarea></label>` +
    `</div><div class="btns"><button data-act="newRoom">Opret rum og start Claude</button></div>`
  )
}

/**
 * One way to start a Claude in a room: a button with a fixed task starts it at once (in the ops room,
 * some fill the box instead, to finish first), or your own first message and Start.
 */
function newClaude(r: Room, prompt: string, heading: boolean, config: KontorConfig): string {
  const buttons = r.ops
    ? config.opsActions.map(
        (o, i) =>
          `<button data-ops="${i}" title="${o.prompt.includes('|') ? 'Skriver beskeden i feltet, så du kan gøre den færdig' : `Starter en Claude med ${esc(o.prompt)}`}">${esc(o.label)}</button>`
      )
    : quickActions(r, config.simRepos).map((q) => `<button data-quick="${q}" title="Starter en ny Claude i rummet med opgaven">${esc(QUICK_LABEL[q])}</button>`)
  return (
    (heading ? '<h4>Ny Claude i rummet</h4>' : '') +
    (buttons.length ? `<div class="btns">${buttons.join('')}</div>` : '') +
    `<textarea id="hire-prompt" aria-label="Første besked til Claude" placeholder="Din egen første besked (valgfri)">${esc(prompt)}</textarea>` +
    `<div class="btns"><button data-act="hire">Start Claude</button></div>`
  )
}

/** Your queue: agents waiting for you, then PRs (red CI, reviews, comments to answer). */
export function receptionCard(world: World, privacy: boolean, now: number): string {
  const items = queueOf(world)
  const list = items
    .map((q) => {
      if (q.agent) {
        const [mark, what] = q.agent.state === 'blocked' ? ['!', 'venter'] : q.agent.state === 'waiting' ? ['?', 'spørger'] : ['✓', 'færdig']
        return (
          `<div class="task"><span>${mark} ${esc(titleOf(q.agent, world, privacy))} <span class="muted">${what} i ${esc(duration(now - q.agent.since))}</span></span>` +
          `<button data-focus="${esc(q.key)}">Gå til</button></div>`
        )
      }
      if (q.gate)
        return (
          `<div class="task"><span>◆ Beslutning: ${privacy ? '<span class="muted">skjult</span>' : esc(q.gate.question)}</span>` +
          `<button data-focus="${esc(q.coordinatorKey)}">Gå til ordstyreren</button></div>`
        )
      return (
        `<div class="task"><span>✉ ${esc(TASK_LABEL[q.task.kind])}: !${q.task.prId}${privacy ? '' : ` ${esc(q.task.title)}`} ` +
        `<span class="muted">${esc(q.task.repo)}${q.task.kind === 'review' && q.task.author ? ` · ${esc(q.task.author)}` : ''}</span></span>` +
        `<button data-task="${esc(q.key)}">Åbn PR</button></div>`
      )
    })
    .join('')
  return (
    `<button class="x" data-act="close" title="Luk">×</button><h3>DJ-pulten</h3>` +
    (list || '<p>Ingen venter på dig.</p>') +
    (world.adoProblem ? `<p class="muted">Azure DevOps svarede ikke, så PR'erne er som sidst: ${esc(world.adoProblem)}</p>` : '') +
    `<div class="btns" style="margin-top:6px"><button data-act="next">Næste <span class="muted">(n)</span></button></div>`
  )
}

const RUN_TEXT: Record<PipelineRun['status'], string> = { queued: 'i kø', running: 'kører', succeeded: 'lykkedes', failed: 'fejlede', canceled: 'annulleret' }

export function pipelineCard(lane: PipelineLane, now: number): string {
  const list = lane.runs
    .map(
      (r) =>
        `<div class="task"><span><b class="run-${r.status}">${RUN_TEXT[r.status]}</b> ${esc(r.name)} · ${esc(r.stage)} ` +
        `<span class="muted">${r.by ? `${esc(r.by)} · ` : ''}${esc(ago(now - r.at))}</span></span>` +
        (r.url ? `<button data-run="${esc(r.id)}">Åbn</button>` : '') +
        `</div>`
    )
    .join('')
  return `<button class="x" data-act="close" title="Luk">×</button><h3>${esc(lane.name)}</h3><div class="muted">Nyeste kørsler</div>${list || '<p class="muted">Ingen kørsler.</p>'}`
}

/** What the setup card holds while it is being filled in: the config's lists as text. */
export interface SetupForm {
  adoOrg: string
  prProjects: string
  backlogProject: string
  backlogTeam: string
  pipelines: string
  opsFolder: string
  opsActions: string
  defaultBase: string
  simRepos: string
}

export function setupForm(c: KontorConfig): SetupForm {
  return {
    adoOrg: c.adoOrg,
    prProjects: c.prProjects.join(', '),
    backlogProject: c.backlogProject,
    backlogTeam: c.backlogTeam,
    pipelines: pipelinesToText(c.pipelines),
    opsFolder: c.opsFolder,
    opsActions: opsToText(c.opsActions),
    defaultBase: c.defaultBase,
    simRepos: c.simRepos.join(', ')
  }
}

/** The first start's questions, and later ⋯ → Opsætning. Everything can be left empty. */
export function setupCard(f: SetupForm, first: boolean): string {
  const input = (id: keyof SetupForm, label: string, hint: string) =>
    `<label>${esc(label)}<input id="cfg-${id}" value="${esc(f[id])}" placeholder="${esc(hint)}"></label>`
  const area = (id: keyof SetupForm, label: string, hint: string) =>
    `<label>${esc(label)}<textarea id="cfg-${id}" rows="4" placeholder="${esc(hint)}">${esc(f[id])}</textarea></label>`
  return (
    `<button class="x" data-act="close" title="Luk">×</button><h3>Opsætning</h3>` +
    `<div class="muted">${first ? 'Velkommen. ' : ''}Svarene gemmes i orca-agent-tycoon.config.json ved siden af plugin-mappen og kommer ikke i git. ` +
    `Alt kan stå tomt; så er den del slået fra. Knappernes beskeder kan rettes i filen.</div>` +
    `<div class="form">` +
    input('adoOrg', 'Azure DevOps-organisation', 'fx min-org (fra dev.azure.com/min-org)') +
    input('prProjects', "Projekter med dine PR'er", 'fx Mobilapp, Backend') +
    input('backlogProject', "PBI-listens projekt", 'fx Mobilapp') +
    input('backlogTeam', "PBI-listens team", 'fx Mobilapp Team') +
    area('pipelines', 'Pipelines, én pr. linje', 'App | Mobilapp | build 101, 102\nAPI | Backend | release 7') +
    input('opsFolder', 'Driftsrummets mappe', 'fx ~/Drift') +
    area('opsActions', 'Driftsrummets knapper, én pr. linje', 'Support-mails = /support-mails\nDeploy = /deploy | til test') +
    input('defaultBase', 'Startpunkt for nye rum', 'origin/main') +
    input('simRepos', 'Repos med "Test i sim"', 'fx Mobilapp') +
    `</div><p class="muted">Azure DevOps læses med din AZURE_DEVOPS_EXT_PAT fra miljøet eller ~/.zshrc; den gemmes ikke her. ` +
    `Et | i en knaps besked sætter den i feltet, så du kan gøre den færdig, med markøren dér.</p>` +
    `<div class="btns"><button data-act="saveSetup">Gem opsætningen</button></div>`
  )
}

/** An Orca bot: its agents and the automations it runs. */
export function botCard(r: Room, agents: readonly Agent[], runs: readonly Robot[], world: World, privacy: boolean, now: number): string {
  const when = (rb: Robot) => (!rb.enabled ? 'slået fra' : rb.nextRunAt ? (rb.nextRunAt > now ? `næste om ${duration(rb.nextRunAt - now)}` : 'kører nu') : 'slået til')
  return (
    `<button class="x" data-act="close" title="Luk">×</button><h3>${esc(r.label)}</h3><div class="muted">Orca-bot</div>` +
    rows([
      ['Agenter', agents.map((a) => `${esc(titleOf(a, world, privacy))} <span class="muted">${esc(STATE[a.state].toLowerCase())}</span>`).join('<br>') || '0'],
      ['Automationer', runs.map((rb) => `${esc(rb.name)} <span class="muted">${esc(when(rb))}</span>`).join('<br>') || null]
    ]) +
    `<div class="btns"><button data-act="openRoom">Åbn workspace</button></div>`
  )
}

/** The guest who joins the party when enough agents work at once. */
export function guestCard(name: string, minParty: number): string {
  return `<button class="x" data-act="close" title="Luk">×</button><h3>${esc(name)}</h3><div class="muted">Gæst</div><p>Kommer ind og fester med, når mindst ${minParty} agenter er i gang på én gang, og går igen, når festen stilner af.</p>`
}

export function robotCard(r: Robot, now: number): string {
  const next = r.nextRunAt ? (r.nextRunAt > now ? `om ${duration(r.nextRunAt - now)}` : 'nu') : '—'
  return (
    `<button class="x" data-act="close" title="Luk">×</button><h3>${esc(r.name)}</h3><div class="muted">Orca-automation</div>` +
    rows([
      ['Status', r.enabled ? 'Slået til' : 'Slået fra'],
      ['Næste kørsel', r.enabled ? esc(next) : null]
    ])
  )
}

export function statsView(world: World, privacy: boolean): string {
  const s = world.stats
  const best = world.agents.find((a) => a.key === world.employeeOfDay)
  const stat = (label: string, value: string) => `<div class="stat"><b>${esc(value)}</b>${esc(label)}</div>`
  const tokens = tokensText(s.tokens)
  return (
    `<div class="grid">` +
    stat('værktøjskald i dag', String(s.toolCalls)) +
    stat('agentarbejde', duration(s.workingMinutes * 60000)) +
    stat('flest på én gang', String(s.maxConcurrent)) +
    stat('testkørsler', String(s.tests)) +
    stat('git push', String(s.pushes)) +
    stat('subagenter', String(s.subagents)) +
    stat('blokeringer', String(s.blockedCount)) +
    stat('nye tokens', tokens) +
    `</div>` +
    (s.topTools.length ? `<div class="muted">Mest brugt: ${s.topTools.map((t) => `${esc(t.tool)} ${t.count}`).join(' · ')}</div>` : '') +
    (best ? `<h4>🏆 Dagens medarbejder</h4><div>${esc(titleOf(best, world, privacy))} <span class="muted">(${best.toolCallsToday} kald)</span></div>` : '') +
    `<h4>Præstationer</h4><div class="grid">` +
    world.achievements
      .map((a) => `<div class="ach${a.unlockedAt ? '' : ' locked'}"><b>${a.unlockedAt ? '★' : '☆'} ${esc(a.title)}</b><br><span class="muted">${esc(a.description)}</span></div>`)
      .join('') +
    `</div><div class="muted">Hatte: level 2 kasket, 3 hue, 4 høretelefoner, 5 høj hat, 6 krone, 7 krone med ædelsten. Level stiger med værktøjskald.</div>`
  )
}

/** "Dagen": the timeline or the statistics, and the standup to copy. */
export function dayView(tab: 'timeline' | 'stats', body: string): string {
  const on = (t: string) => (t === tab ? ' class="on"' : '')
  return (
    `<div class="btns" style="margin-bottom:6px"><button data-tab="timeline"${on('timeline')}>Tidslinje</button><button data-tab="stats"${on('stats')}>Statistik</button>` +
    `<button data-act="standup" title="Kopiér dagens standup til udklipsholderen">Kopiér standup</button></div>` +
    body
  )
}

/** Today's bars per agent, with the replay cursor when a replay runs. */
export function timelineView(day: DayHistory, world: World, privacy: boolean, now: number, cursor: number | null, speed: number): string {
  const segs = segmentsByKey(day.entries, now)
  const keys = Object.keys(segs).filter((k) => segs[k].length)
  const from = Math.min(...keys.flatMap((k) => segs[k].map((s) => s.from)), now - 3600_000)
  const span = Math.max(60_000, now - from)
  const pct = (t: number) => `${(((t - from) / span) * 100).toFixed(2)}%`
  const label = (k: string) => {
    const live = world.agents.find((a) => a.key === k)
    if (live) return titleOf(live, world, privacy)
    return privacy ? 'Tidligere agent' : (day.meta[k]?.title ?? 'Agent')
  }
  const hour = (t: number) => new Date(t).toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' })
  const bars = keys
    .map((k) => {
      const parts = segs[k].map((s) => `<i class="s-${s.s}" style="left:${pct(s.from)};width:${pct(from + (s.to - s.from))}"></i>`).join('')
      const cur = cursor != null ? `<span class="cursor" style="left:${pct(cursor)}"></span>` : ''
      return `<div class="tl-row"><span class="lbl" title="${esc(label(k))}">${esc(label(k))}</span><div class="tl-bar">${parts}${cur}</div></div>`
    })
    .join('')
  return (
    `<div class="btns" style="margin-bottom:6px"><button data-act="replay">${cursor != null ? 'Stop genafspilning' : '▶ Genafspil dagen'}</button>` +
    `<button data-act="speed">Hastighed ×${speed}</button><span class="muted">${esc(hour(from))}–${esc(hour(now))} · grøn arbejder, rød tilladelse, gul svar, grå færdig</span></div>` +
    (bars || '<div class="muted">Ingen aktivitet registreret i dag endnu.</div>')
  )
}

/** The sprint's PBIs and Bugs, filtered by person and state, each with a way to start working on it. */
export function backlogView(
  b: Backlog | null,
  person: string,
  shown: ReadonlySet<string>,
  rooms: readonly Room[],
  loading: boolean,
  effort: Readonly<Record<string, Effort>>
): string {
  if (!b) return '<span class="muted">Henter PBI\'er fra Azure DevOps…</span>'
  const frame = { past: '', current: ' (aktiv)', future: ' (kommende)' } as const
  const sprintSelect = `<select id="bl-sprint" aria-label="Sprint">${b.sprints
    .map((s) => `<option value="${esc(s.path)}"${s.path === b.sprint ? ' selected' : ''}>${esc(s.name)}${frame[s.timeFrame]}</option>`)
    .join('')}</select>`
  const people = [...new Map(b.items.filter((w) => w.assignee).map((w) => [w.assignee!, w.assigneeName ?? w.assignee!])).entries()].sort((x, y) => x[1].localeCompare(y[1]))
  const personOptions: [string, string][] = [['mine', 'Mine'], ['all', 'Alle'], ...people]
  const personSelect = `<select id="bl-person" aria-label="Person">${personOptions
    .map(([v, label]) => `<option value="${esc(v)}"${v === person ? ' selected' : ''}>${esc(label)}</option>`)
    .join('')}</select>`
  const mine = byPerson(b.items, person, b.me)
  const chips = stateCounts(mine, b.states)
    .map((c) => `<button data-state="${esc(c.state)}"${shown.has(c.state) ? ' class="on"' : ''}>${esc(c.state)} ${c.count}</button>`)
    .join('')
  const list = filterItems(b.items, { person, shown }, b.me)
  const rows = list
    .map((w) => {
      const room = rooms.find((r) => r.pbi === w.id)
      const start = room ? `<button data-pbi-room="${esc(room.id)}">Gå til rummet</button>` : `<button data-pbi-start="${w.id}">Start i nyt rum</button>`
      const spent = effort[w.id]
      return (
        `<div class="pbi"><div class="pbi-main"><div class="pbi-title"><span class="muted">${w.type === 'Bug' ? 'Bug' : 'PBI'} ${w.id}</span> ${esc(w.title)}</div>` +
        `<div class="muted">${esc(w.state)} · ${esc(w.assigneeName ?? 'Ingen ansvarlig')}` +
        `${spent ? ` · ${esc(duration(spent.ms))} agentarbejde · ${spent.prompts} prompts` : ''}</div></div>` +
        `<div class="pbi-act">${start}<button data-pbi-ado="${w.id}" title="Åbn i Azure DevOps">ADO</button></div></div>`
      )
    })
    .join('')
  const empty = b.items.length ? 'Ingen PBI\'er passer til filteret.' : 'Ingen PBI\'er i sprintet.'
  return (
    (b.problem ? `<div class="problem-inline">${esc(b.problem)}</div>` : '') +
    `<div class="bl-head">${sprintSelect}${personSelect}<button data-act="bl-refresh"${loading ? ' disabled' : ''}>${loading ? 'Henter…' : 'Opdatér'}</button></div>` +
    (person === 'mine' && !b.me ? '<div class="muted">Orca Agent Tycoon ved ikke, hvem du er i Azure DevOps, så "Mine" er tom.</div>' : '') +
    (chips ? `<div class="chips">${chips}</div>` : '') +
    (rows || `<div class="muted">${empty}</div>`)
  )
}
