// The plugin's panel, also used as the full-tab editor for .kontor files: draws the office from the
// worker's World and turns clicks into worker requests.
import type { ActionResult, Agent, Backlog, DayHistory, HistoryEntry, OfficeEvent, QuickAction, Room, RoomPr, World } from '../protocol.ts'
import { defaultShown } from '../lib/backlog.ts'
import { queueOf } from '../lib/devops.ts'
import { activityOf } from '../lib/tools.ts'
import { opsFromText, pipelinesFromText, splitList, type KontorConfig } from '../lib/config.ts'
import { defaultPrompt, defaultRoomName, kindOfRef, slugRoomName, type RoomKind } from '../lib/rooms.ts'
import { pbiOf } from '../lib/text.ts'
import { Cast, GUEST, type Actor, type CastOptions } from './actors.ts'
import { computeLayout, type Layout, type Rect } from './layout.ts'
import * as D from './draw.ts'
import * as UI from './ui.ts'
import { playAchievement, playDone, playKnock, unlockAudio } from './sound.ts'

type Selection =
  | { kind: 'agent'; key: string }
  | { kind: 'helper'; id: string; parent: string }
  | { kind: 'room'; id: string }
  | { kind: 'hire'; roomId: string }
  | { kind: 'reception' }
  | { kind: 'robot'; id: string }
  | { kind: 'pipeline'; id: string }
  | { kind: 'newRoom' }
  | { kind: 'guest' }
  | { kind: 'setup' }

// The html panel has orca.document too, but only the tab ever receives one. A custom editor must also ask
// for its document; the office keeps nothing in it.
let inEditor = false
orca.document?.get().then(() => {
  inEditor = true
  renderBar()
})

const style = document.createElement('style')
style.textContent = UI.CSS
document.head.append(style)
document.body.innerHTML =
  '<div id="bar"></div><div id="problem"></div><div id="drawer"></div><div id="stage"><canvas aria-label="Orca Agent Tycoon: dine Claude-sessioner som figurer på et diskotek"></canvas></div><div id="card"></div><div id="toasts"></div>'
const $ = (id: string) => document.getElementById(id) as HTMLElement
const bar = $('bar')
const problem = $('problem')
const drawer = $('drawer')
const stage = $('stage')
const card = $('card')
const toasts = $('toasts')
const canvas = stage.querySelector('canvas') as HTMLCanvasElement
const g = canvas.getContext('2d') as CanvasRenderingContext2D

let world: World | null = null
let history: DayHistory | null = null
let selected: Selection | null = null
let hover: Selection | null = null
let drawerMode: 'day' | 'backlog' | null = null
let dayTab: 'timeline' | 'stats' = 'timeline'
let menuOpen = false
/** Requests in flight, by what they would do: a second click on the same button waits for the first. */
const pending = new Set<string>()
let backlog: Backlog | null = null
let blPerson = 'mine'
let blShown: Set<string> | null = null
let blLoading = false
let confirmHome = false
let confirmCleanup = false
let hirePrompt = ''
const freshForm = (): UI.NewRoomForm => ({ kind: 'feature', repoId: '', ref: '', name: '', base: world?.config.defaultBase ?? '', prompt: '', nameEdited: false, promptEdited: false })
let form = freshForm()
let setup: UI.SetupForm | null = null
/** The first start's setup card opens by itself, once. */
let setupShown = false
let replay: { cast: Cast; entries: HistoryEntry[]; end: number; t: number } | null = null
let speed = 120
const live = new Cast()
let layout: Layout | null = null
let layoutKey = ''
let scale = 2
let lastFrame = 0
let lastCard = ''
let lastBar = ''
let signs: { rect: Rect; plus: Rect; roomId: string }[] = []

const SPEEDS = [60, 120, 300, 600]
const privacy = () => world?.settings.privacy ?? false

function request<T = ActionResult>(name: string, input?: unknown, timeoutMs = 60_000): Promise<T> {
  const call = orca.plugin.request as (n: string, i?: unknown, o?: { timeoutMs?: number }) => Promise<unknown>
  return call(name, input, { timeoutMs }) as Promise<T>
}

function toast(text: string, ms = 3500): void {
  const el = document.createElement('div')
  el.className = 'toast'
  el.textContent = text
  toasts.append(el)
  setTimeout(() => el.remove(), ms)
}

async function act(name: string, input?: unknown, timeoutMs?: number): Promise<ActionResult | null> {
  try {
    const result = await request(name, input, timeoutMs)
    toast(result.message, result.message.length > 120 ? 8000 : 3500)
    return result
  } catch (e) {
    toast(`Det lykkedes ikke: ${(e as Error)?.message ?? e}`)
    return null
  }
}

/** Runs one request per key at a time, so a double click cannot, say, make two rooms. */
async function once<T>(key: string, button: HTMLButtonElement, fn: () => Promise<T>): Promise<T | undefined> {
  if (pending.has(key)) return undefined
  pending.add(key)
  button.disabled = true
  try {
    return await fn()
  } finally {
    pending.delete(key)
    button.disabled = false
  }
}

/** Puts a message in the room card's box to finish, with the cursor where `|` is. */
function prefill(text: string): void {
  const caret = text.indexOf('|')
  hirePrompt = text.replace('|', '')
  renderCard(true)
  const box = card.querySelector<HTMLTextAreaElement>('#hire-prompt')
  if (!box) return
  box.focus()
  const at = caret < 0 ? box.value.length : caret
  box.setSelectionRange(at, at)
}

/** Fills in the name and the first message from the link, unless the person wrote their own. */
function refreshFormDefaults(): void {
  if (!form.nameEdited) form.name = defaultRoomName(form.kind, form.ref)
  if (!form.promptEdited) form.prompt = world ? defaultPrompt(form.kind, form.ref, world.config.prompts) : ''
}

/** The focused room's repo, else the first repo. */
function defaultRepoId(view: World): string {
  const focused = view.rooms.find((r) => r.focused)?.repo
  const pick = view.repos.find((r) => r.name === focused) ?? view.repos[0]
  return pick?.id ?? ''
}

/** Automations shown as robots: a bot's own show at its station instead. */
function robotsShown(view: World): World['robots'] {
  return view.robots.filter((r) => !r.botId || !view.rooms.some((room) => room.bot === r.botId))
}

function castOptions(view: World): CastOptions {
  return { sleepAfterMs: view.settings.sleepAfterMinutes * 60_000, ghostAfterMs: view.settings.ghostAfterHours * 3_600_000 }
}

// ---------- replay: the day's log played back through a second cast ----------

function replayWorld(r: NonNullable<typeof replay>): World {
  const base = world as World
  const last = new Map<string, HistoryEntry>()
  for (const e of r.entries) {
    if (e.t > r.t) break
    last.set(e.k, e)
  }
  const rooms = new Map<string, Room>()
  const agents: Agent[] = []
  for (const [k, e] of last) {
    if (e.s === 'gone') continue
    const meta = history?.meta[k] ?? { title: 'Agent', room: 'Ukendt' }
    const outside = meta.room === 'Udenfor Orca'
    if (!outside && !rooms.has(meta.room)) {
      const [repo, ...rest] = meta.room.split(' · ')
      const label = rest.join(' · ') || meta.room
      rooms.set(meta.room, {
        id: meta.room,
        repo,
        branch: '',
        label,
        pbi: pbiOf(label.replace(' · ', '-'), base.config.workItemDigits),
        prUrl: null,
        focused: false,
        lastActivityAt: 0,
        path: null,
        main: false,
        ops: false,
        bot: null,
        pr: null,
        git: null,
        pbiState: null,
        finished: false,
        effort: null
      })
    }
    agents.push({
      key: k,
      roomId: outside ? null : meta.room,
      kind: 'claude',
      title: meta.title,
      state: e.s,
      outcome: null,
      since: e.t,
      updatedAt: e.t,
      tool: null,
      toolInput: null,
      prompt: null,
      lastMessage: null,
      terminal: null,
      sessionId: null,
      pid: null,
      live: true,
      outside,
      unseen: false,
      parentKey: null,
      context: null,
      compactedAt: null,
      helpers: [],
      toolCallsToday: 0,
      level: 1,
      recent: []
    })
  }
  return { ...base, at: r.t, rooms: [...rooms.values()].sort((a, b) => a.id.localeCompare(b.id)), agents, robots: [], prTasks: [], pipelines: [], orchestrations: [] }
}

/** Fetches a sprint's PBIs; the first load shows every state but finished and parked work. */
async function loadBacklog(sprint?: string, refresh = false): Promise<void> {
  blLoading = true
  renderDrawer()
  try {
    // Orca refuses input with undefined fields, so leave out what is not set.
    backlog = await request<Backlog>('kontoret.backlog', { ...(sprint ? { sprint } : {}), ...(refresh ? { refresh } : {}) })
    blShown ??= defaultShown(backlog.states)
  } catch (e) {
    backlog = { sprints: backlog?.sprints ?? [], sprint: sprint ?? null, items: [], states: [], me: null, problem: `Kunne ikke hente PBI'er: ${(e as Error)?.message ?? e}` }
  }
  blLoading = false
  renderDrawer()
}

/** Opens the "Nyt rum" card filled in from a PBI: its link, a name from its title and start-pbi. */
function startFromPbi(id: number): void {
  const item = backlog?.items.find((w) => w.id === id)
  if (!item || !world) return
  form = {
    kind: 'feature',
    repoId: defaultRepoId(world),
    ref: item.url,
    name: slugRoomName(item.id, item.title),
    base: world.config.defaultBase,
    prompt: defaultPrompt('feature', item.url, world.config.prompts),
    nameEdited: true,
    promptEdited: false
  }
  selected = { kind: 'newRoom' }
  renderCard(true)
}

async function loadHistory(): Promise<void> {
  try {
    history = await request<DayHistory>('kontoret.history', {})
  } catch {
    history = null
  }
  renderDrawer()
}

function startReplay(): void {
  if (!history?.entries.length) return toast('Der er ingen aktivitet at genafspille endnu.')
  const entries = [...history.entries].sort((a, b) => a.t - b.t)
  replay = { cast: new Cast(), entries, end: Date.now(), t: entries[0].t }
  renderBar()
}

function stopReplay(): void {
  replay = null
  renderBar()
  renderDrawer()
}

// ---------- layout and canvas size ----------

function ensureLayout(view: World, cast: Cast, now: number, o: CastOptions): Layout {
  // The body, not the root: the root's width includes the scrollbar gutter kept free when nothing scrolls.
  const width = Math.max(150, document.body.clientWidth)
  const height = window.innerHeight - stage.offsetTop // everything above the office: toolbar, problem line and drawer
  const ghost = (a: Agent) => cast.isGhost(a, now, o)
  const bots = new Set(view.rooms.filter((r) => r.bot).map((r) => r.id))
  const atStation = (a: Agent) => bots.has(a.roomId ?? '')
  const resting = (a: Agent) => a.state === 'done' && !a.outside && !a.unseen && !atStation(a) && !ghost(a)
  const needs = {
    desks: cast.deskNeeds(view),
    queue: view.agents.filter((a) => !atStation(a) && (a.state === 'blocked' || a.unseen || (a.state === 'working' && activityOf(a.tool, a.toolInput) === 'boss'))).length,
    lounge: view.agents.filter((a) => resting(a) && !cast.sleeping(a, now, o)).length,
    sleepers: view.agents.filter((a) => resting(a) && cast.sleeping(a, now, o)).length,
    ghosts: view.agents.filter((a) => ghost(a) && !atStation(a)).length,
    outside: view.agents.filter((a) => a.outside).length,
    pipelines: view.pipelines.length,
    robots: robotsShown(view).length
  }
  const key = JSON.stringify([width, height, view.rooms.map((r) => `${r.id}|${r.label}|${r.focused}`), [...needs.desks], needs])
  if (key !== layoutKey || !layout) {
    // Big pixels (3) on a wide panel, but only while the whole office still fits its height.
    const at = (s: number) => computeLayout(view.rooms, needs, Math.max(150, Math.floor(width / s)))
    const big = width >= 540 ? at(3) : null
    const next = big && big.H * 3 <= height ? big : at(2)
    scale = next === big ? 3 : 2
    if (layout && layout.W !== next.W) cast.snap() // a resize moves every spot; nobody should walk across the office for it
    layoutKey = key
    layout = next
    const dpr = window.devicePixelRatio || 1
    canvas.style.width = `${layout.W * scale}px`
    canvas.style.height = `${layout.H * scale}px`
    canvas.width = Math.round(layout.W * scale * dpr)
    canvas.height = Math.round(layout.H * scale * dpr)
    g.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0)
    g.imageSmoothingEnabled = false
  }
  return layout
}

// ---------- drawing ----------

const CI_DOT: Record<RoomPr['ci'], string> = { ok: '#2e9d48', failed: '#d64545', running: '#e0a400', queued: '#90a4ae', none: '' }

/** The sign's status line: the PR (CI, votes, comment threads) and git (not committed, not pushed, behind). */
function signStatus(r: Room): D.Seg[] {
  const segs: D.Seg[] = []
  const pr = r.pr
  if (r.finished) segs.push({ text: '✓ færdig', color: '#2e7d32' })
  else if (pr) {
    segs.push({ text: `!${pr.id}`, color: '#37474f' })
    if (pr.status === 'draft') segs.push({ text: 'kladde', color: '#78909c' })
    if (pr.ci !== 'none') segs.push({ icon: 'dot', color: CI_DOT[pr.ci] })
    if (pr.review === 'approved') segs.push({ text: `✓${pr.approvals}`, color: '#2e7d32' })
    else if (pr.review === 'rejected') segs.push({ text: '✗', color: '#c62828' })
    else if (pr.review === 'waiting') segs.push({ text: '…', color: '#c88a00' })
    if (pr.threads) {
      const color = pr.unanswered ? '#c88a00' : '#90a4ae'
      segs.push({ icon: 'mail', color }, { text: String(pr.threads), color })
    }
  }
  const git = r.git
  if (git?.changed) segs.push({ text: `±${git.changed}`, color: '#c88a00' })
  if (git?.unpushed) segs.push({ text: `↑${git.unpushed}`, color: '#1e63d6' })
  if (git?.behind) segs.push({ text: `↓${git.behind}`, color: '#78909c' })
  return segs
}

function render(view: World, cast: Cast, L: Layout, now: number, t: number): void {
  const p = new D.Painter(g, scale)
  const date = new Date(now)
  // The party grows with the number of agents working at once.
  const party = view.agents.filter((a) => a.state === 'working').length
  g.clearRect(0, 0, L.W, L.H)
  D.floor(p, L)
  D.wall(p, L, t, date.getHours(), date.getMinutes(), party)
  const plusLit = (id: string) => [hover, selected].some((s) => s?.kind === 'hire' && s.roomId === id)
  signs = L.islands.map((it) => {
    const { sign, plus } = D.island(p, it, it.room.repo, it.room.label, signStatus(it.room), plusLit(it.room.id))
    return { rect: sign, plus, roomId: it.room.id }
  })
  D.danceFloor(p, L, party, t)
  D.loungeBack(p, L)
  D.outsideArea(p, L)
  D.pipelines(p, L, view.pipelines, t)
  D.robots(p, L, robotsShown(view), now, t)
  for (const st of L.robots?.stations ?? []) {
    const room = view.rooms.find((r) => r.id === st.roomId)
    if (room) D.botLabel(p, st, room.label, view.robots.filter((r) => r.botId === room.bot), now)
  }

  const agents = new Map(view.agents.map((a) => [a.key, a]))
  const items: { z: number; draw: () => void }[] = []
  for (const it of L.islands) {
    const color = D.roomColor(it.room.repo)
    for (const cell of it.cells) items.push({ z: cell.seat.y + 11.5, draw: () => D.seat(p, cell, color) })
    for (const table of it.tables) items.push({ z: table.y + table.h, draw: () => D.table(p, table, color) })
    if (it.room.finished) items.push({ z: it.y + it.h, draw: () => D.movingBoxes(p, it) })
  }
  for (const st of L.robots?.stations ?? []) {
    const states = view.agents.filter((a) => a.roomId === st.roomId).map((a) => a.state)
    const screen = states.includes('blocked') ? 'blocked' : states.includes('waiting') ? 'waiting' : states.includes('working') ? 'work' : 'off'
    items.push({ z: st.y + 14.5, draw: () => D.botDesk(p, st, screen, t) })
  }
  if (party >= 2) items.push({ z: L.dance.ball.y + 7, draw: () => D.discoBall(p, L, t) })
  for (const s of L.lounge.sofas) items.push({ z: s.y + 13, draw: () => D.sofaFront(p, s) })
  items.push({ z: L.lounge.machine.y + L.lounge.machine.h, draw: () => D.bar(p, L.lounge.machine, t) })
  items.push({ z: L.lounge.plant.y + 14, draw: () => D.plant(p, L.lounge.plant) })
  for (const table of L.outside?.tables ?? []) items.push({ z: table.y + table.h, draw: () => D.cafeTable(p, table) })
  const waiting = view.agents.filter((a) => !a.outside && (a.state === 'blocked' || a.state === 'waiting')).length
  const turn = view.agents.filter((a) => a.unseen).length
  const papers = view.prTasks.length + view.orchestrations.reduce((n, o) => n + o.gates.length, 0)
  items.push({ z: L.reception.me.y + 12, draw: () => D.me(p, L, party, t) })
  items.push({ z: L.reception.y + L.reception.h, draw: () => D.reception(p, L, waiting, turn, papers, party, t) })

  const clock = Date.now()
  for (const actor of cast.actors.values()) {
    const agent = agents.get(actor.agentKey)
    const fading = actor.leaving && actor.vanishAt ? Math.min(1, (clock - actor.vanishAt) / 600) : 0
    if (actor.kind === 'helper') {
      if (!fading) items.push({ z: actor.y + 8, draw: () => D.helper(p, actor, t) })
      continue
    }
    const extras: D.PersonExtras = {
      level: agent?.level ?? 1,
      trophy: !!agent && agent.key === view.employeeOfDay && agent.toolCallsToday > 0,
      contextPct: agent?.context ? agent.context.used / agent.context.window : null,
      alpha: 1 - fading,
      cowboy: actor.kind === 'guest'
    }
    items.push({ z: actor.y + 12, draw: () => D.person(p, actor, t, extras) })
  }
  items.sort((a, b) => a.z - b.z)
  for (const it of items) it.draw()

  D.night(p, L, D.darkness(party))
  D.partyLights(p, L, party, t)
  overlays(p, L, view, cast, agents, t)
}

function overlays(p: D.Painter, L: Layout, view: World, cast: Cast, agents: Map<string, Agent>, t: number): void {
  const clock = Date.now()
  const mail = new Set(view.rooms.filter((r) => r.pr && r.pr.unanswered > 0).map((r) => r.id))
  for (const actor of cast.actors.values()) {
    const x = Math.round(actor.x)
    const y = Math.round(actor.y)
    if (actor.kind === 'helper') {
      if (clock - actor.bornAt < 600) D.puff(p, x + 3, y + 4, (clock - actor.bornAt) / 600)
      if (actor.leaving && actor.vanishAt) D.puff(p, x + 3, y + 4, Math.min(1, (clock - actor.vanishAt) / 600))
      continue
    }
    if (actor.kind === 'guest') {
      if (!actor.vanishAt) D.tag(p, GUEST.name, x + 4, y + 13, L)
      continue
    }
    const agent = agents.get(actor.agentKey)
    if (!agent || actor.leaving || actor.path.length) continue
    // Someone wrote on the room's PR and waits for an answer: the idle agents hold the letter.
    if (agent.roomId && mail.has(agent.roomId) && agent.state !== 'working' && actor.pose !== 'ghost') D.letter(p, x, y, t)
    if (actor.pose === 'cheer') D.confetti(p, x, y, t)
    if (agent.outcome === 'failure' && actor.bubble === '…') D.smoke(p, x, y, t)
    if (actor.shredUntil > clock) D.shredder(p, x, y, t)
    if (actor.bubble === 'z') D.zzz(p, x, y, t)
    else if (actor.bubble) D.bubble(p, x, y, actor.bubble, actor.bubble === '!' ? '#d64545' : actor.bubble === '✓' ? '#2e9d48' : '#c88a00', t, L.W)
    else if (agent.context && agent.state === 'working') D.contextBar(p, x, y, agent.context.used / agent.context.window, t)
  }
  for (const sel of [hover, selected]) {
    if (!sel) continue
    const target = actorOf(sel, cast)
    if (!target) continue
    const agent = agents.get(target.agentKey)
    const label = target.kind === 'helper' ? (target.helper?.type ?? 'hjælper') : agent ? UI.titleOf(agent, view, privacy()) : ''
    const w = target.kind === 'helper' ? 6 : 8
    const h = target.kind === 'helper' ? 8 : 12
    if (sel === selected && Math.floor(t * 3) % 2) p.px(Math.round(target.x) - 1, Math.round(target.y) + h, w + 2, 1, '#ffd54f')
    if (label) D.tag(p, p.fit(label, Math.min(90, L.W - 6), 3.4), Math.round(target.x) + w / 2, Math.round(target.y) + h + 1, L)
  }
}

function actorOf(sel: Selection, cast: Cast): Actor | undefined {
  if (sel.kind === 'agent') return cast.actors.get(sel.key)
  if (sel.kind === 'helper') return cast.actors.get(`h:${sel.id}`)
  return undefined
}

// ---------- the loop ----------

function frame(ms: number): void {
  requestAnimationFrame(frame)
  if (document.hidden || !world || (lastFrame && ms - lastFrame < 40)) return
  const dt = Math.min(0.1, (ms - lastFrame) / 1000)
  lastFrame = ms
  if (replay) {
    replay.t = Math.min(replay.end, replay.t + dt * 1000 * speed)
    if (replay.t >= replay.end) stopReplay()
  }
  const view = replay ? replayWorld(replay) : world
  const cast = replay ? replay.cast : live
  const now = replay ? replay.t : Date.now()
  const o = castOptions(view)
  const L = ensureLayout(view, cast, now, o)
  cast.sync(view, L, now, o)
  cast.step(dt, now)
  render(view, cast, L, now, ms / 1000)
}

// ---------- HTML around the canvas ----------

function renderBar(): void {
  if (!world) return
  const html = UI.toolbar(privacy(), world.settings.sound, drawerMode, inEditor, !!replay, menuOpen)
  if (html !== lastBar) {
    lastBar = html
    bar.innerHTML = html
  }
  const counts = bar.querySelector('#counts')
  if (counts) {
    counts.innerHTML = replay
      ? `<span class="muted">Genafspiller ${new Date(replay.t).toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' })}</span>`
      : UI.counts(world)
  }
  problem.style.display = world.problem ? 'block' : 'none'
  problem.textContent = world.problem ?? ''
}

function renderDrawer(): void {
  if (!world || !drawerMode) {
    drawer.style.display = 'none'
    return
  }
  drawer.style.display = 'block'
  if (drawerMode === 'backlog') drawer.innerHTML = UI.backlogView(backlog, blPerson, blShown ?? new Set(), world.rooms, blLoading, world.effort)
  else if (dayTab === 'stats') drawer.innerHTML = UI.dayView('stats', UI.statsView(world, privacy()))
  else
    drawer.innerHTML = UI.dayView(
      'timeline',
      history ? UI.timelineView(history, world, privacy(), Date.now(), replay?.t ?? null, speed) : '<span class="muted">Henter dagens log…</span>'
    )
}

function cardHtml(force: boolean): string | null {
  if (!world || !selected) return ''
  const now = Date.now()
  const view = world
  const sel = selected
  switch (sel.kind) {
    case 'agent': {
      const agent = view.agents.find((a) => a.key === sel.key)
      return agent ? UI.agentCard(agent, view, privacy(), now, live.isGhost(agent, now, castOptions(view)), confirmHome) : ''
    }
    case 'helper': {
      const parent = view.agents.find((a) => a.key === sel.parent)
      const h = parent?.helpers.find((x) => x.id === sel.id)
      return h ? UI.helperCard(h, parent, view, privacy(), now) : ''
    }
    case 'room':
    case 'hire': {
      if (!force) return null // keep what is typed in the hire box
      const id = sel.kind === 'room' ? sel.id : sel.roomId
      const room = view.rooms.find((r) => r.id === id)
      if (!room) return ''
      if (room.bot)
        return UI.botCard(room, view.agents.filter((a) => a.roomId === id), view.robots.filter((r) => r.botId === room.bot), view, privacy(), now)
      return sel.kind === 'room'
        ? UI.roomCard(room, view.agents.filter((a) => a.roomId === id).length, hirePrompt, confirmCleanup, privacy(), view.config)
        : UI.hireCard(room, hirePrompt, view.config)
    }
    case 'reception':
      return UI.receptionCard(view, privacy(), now)
    case 'robot': {
      const robot = view.robots.find((r) => r.id === sel.id)
      return robot ? UI.robotCard(robot, now) : ''
    }
    case 'pipeline': {
      const lane = view.pipelines.find((l) => l.id === sel.id)
      return lane ? UI.pipelineCard(lane, now) : ''
    }
    case 'guest':
      return UI.guestCard(GUEST.name, GUEST.minParty)
    case 'setup':
      if (!force) return null // keep what is being typed
      setup ??= UI.setupForm(view.config)
      return UI.setupCard(setup, view.setup)
    case 'newRoom': {
      if (!force) return null // keep what is being typed
      if (!view.repos.some((r) => r.id === form.repoId)) form.repoId = defaultRepoId(view)
      return UI.newRoomCard(form, view.repos, view.config.defaultBase)
    }
  }
}

function renderCard(force: boolean): void {
  const html = cardHtml(force)
  if (html === null) return
  if (!html) {
    selected = null
    card.style.display = 'none'
    lastCard = ''
    return
  }
  if (html === lastCard && !force) return
  lastCard = html
  card.innerHTML = html
  card.style.display = 'block'
}

function setWorld(next: World): void {
  world = next
  if (next.setup && !setupShown) {
    setupShown = true
    selected = { kind: 'setup' }
    renderCard(true)
  }
  renderBar()
  renderCard(false)
  if (drawerMode === 'day' && dayTab === 'stats') renderDrawer()
}

// ---------- input ----------

function hitTest(e: MouseEvent): Selection | null {
  if (!layout) return null
  const lx = e.offsetX / scale
  const ly = e.offsetY / scale
  const cast = replay ? replay.cast : live
  const hits = [...cast.actors.values()]
    .filter((a) => !a.leaving)
    .filter((a) => {
      const w = a.kind === 'helper' ? 6 : 8
      const h = a.kind === 'helper' ? 8 : 12
      return lx >= a.x - 1 && lx <= a.x + w + 1 && ly >= a.y - 1 && ly <= a.y + h + 1
    })
    .sort((a, b) => b.y - a.y)
  const actor = hits[0]
  if (actor?.kind === 'guest') return { kind: 'guest' }
  if (actor) return actor.kind === 'helper' ? { kind: 'helper', id: actor.id.slice(2), parent: actor.agentKey } : { kind: 'agent', key: actor.agentKey }
  if (replay) return null
  const inside = (r: Rect) => lx >= r.x && lx <= r.x + r.w && ly >= r.y && ly <= r.y + r.h
  // The + is small, so it gets a pixel of slack on every side.
  const plus = signs.find((s) => inside({ x: s.plus.x - 1, y: s.plus.y - 1, w: s.plus.w + 2, h: s.plus.h + 2 }))
  if (plus) return { kind: 'hire', roomId: plus.roomId }
  const sign = signs.find((s) => inside(s.rect))
  if (sign) return { kind: 'room', id: sign.roomId }
  const r = layout.reception
  if (inside({ x: r.x - 2, y: r.y - 12, w: r.w + 10, h: r.h + 12 })) return { kind: 'reception' }
  const lane = layout.pipelines?.lanes.findIndex(inside) ?? -1
  if (lane >= 0 && world?.pipelines[lane]) return { kind: 'pipeline', id: world.pipelines[lane].id }
  const station = layout.robots?.stations.find(inside)
  if (station) return { kind: 'room', id: station.roomId }
  const robotIndex = layout.robots?.spots.findIndex((s) => inside({ x: s.x - 2, y: s.y - 2, w: 12, h: 18 })) ?? -1
  const robot = world && robotIndex >= 0 ? robotsShown(world)[robotIndex] : undefined
  if (robot) return { kind: 'robot', id: robot.id }
  return null
}

canvas.addEventListener('click', (e) => {
  unlockAudio()
  selected = hitTest(e)
  confirmHome = false
  confirmCleanup = false
  renderCard(true)
})
canvas.addEventListener('mousemove', (e) => {
  hover = hitTest(e)
  canvas.style.cursor = hover ? 'pointer' : 'default'
})
canvas.addEventListener('mouseleave', () => (hover = null))

bar.addEventListener('click', async (e) => {
  const button = (e.target as HTMLElement).closest('button')
  if (!button || !world) return
  unlockAudio()
  const action = button.dataset.act
  if (action !== 'menu' && action !== 'privacy' && action !== 'sound') menuOpen = false
  switch (action) {
    case 'next':
      renderBar()
      return act('kontoret.next')
    case 'newRoom':
      selected = { kind: 'newRoom' }
      renderBar()
      return renderCard(true)
    case 'day':
      drawerMode = drawerMode === 'day' ? null : 'day'
      if (drawerMode && dayTab === 'timeline') await loadHistory()
      break
    case 'backlog':
      drawerMode = drawerMode === 'backlog' ? null : 'backlog'
      if (drawerMode) void loadBacklog(backlog?.sprint ?? undefined)
      break
    case 'menu':
      menuOpen = !menuOpen
      break
    case 'privacy':
      await orca.settings.set('privacy', !privacy())
      break
    case 'sound':
      await orca.settings.set('sound', !world.settings.sound)
      break
    case 'fullscreen':
      renderBar()
      return act('kontoret.fullscreen')
    case 'setup':
      setup = null
      selected = { kind: 'setup' }
      renderCard(true)
      break
  }
  renderBar()
  renderDrawer()
})

// A click anywhere else closes the ⋯ menu. The path, not the target: the bar may be redrawn before the click gets here.
document.addEventListener('click', (e) => {
  if (!menuOpen || e.composedPath().includes(bar)) return
  menuOpen = false
  renderBar()
})

drawer.addEventListener('click', (e) => {
  const button = (e.target as HTMLElement).closest('button')
  if (!button) return
  if (button.dataset.act === 'replay') {
    if (replay) stopReplay()
    else startReplay()
  }
  if (button.dataset.act === 'speed') speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]
  if (button.dataset.act === 'standup') void act('kontoret.standup')
  const { state, pbiStart, pbiRoom, pbiAdo, act: action, tab } = button.dataset
  if (tab === 'timeline' || tab === 'stats') {
    dayTab = tab
    if (tab === 'timeline') void loadHistory()
  }
  if (state && blShown) {
    if (blShown.has(state)) blShown.delete(state)
    else blShown.add(state)
  }
  if (action === 'bl-refresh') void loadBacklog(backlog?.sprint ?? undefined, true)
  if (pbiStart) startFromPbi(Number(pbiStart))
  if (pbiRoom) void act('kontoret.openRoom', { roomId: pbiRoom })
  const ado = pbiAdo ? backlog?.items.find((w) => w.id === Number(pbiAdo)) : undefined
  if (ado) void orca.shell?.openExternal(ado.url)
  renderDrawer()
})

drawer.addEventListener('change', (e) => {
  const el = e.target as HTMLSelectElement
  if (el.id === 'bl-sprint') void loadBacklog(el.value)
  if (el.id === 'bl-person') {
    blPerson = el.value
    renderDrawer()
  }
})

card.addEventListener('click', async (e) => {
  const button = (e.target as HTMLElement).closest('button')
  if (!button || !world || !selected) return
  const sel = selected
  if (button.dataset.kind) {
    form.kind = button.dataset.kind as RoomKind
    refreshFormDefaults()
    renderCard(true)
    return
  }
  const agentKey = sel.kind === 'agent' ? sel.key : null
  const agent = agentKey ? world.agents.find((a) => a.key === agentKey) : undefined
  const roomId = sel.kind === 'room' ? sel.id : sel.kind === 'hire' ? sel.roomId : (agent?.roomId ?? null)
  const room = world.rooms.find((r) => r.id === roomId)
  const { quick, toAgent, focus, task, run, ops } = button.dataset
  if (quick && roomId)
    return void once(`quick:${roomId}:${quick}`, button, () =>
      act('kontoret.quick', { roomId, action: quick as QuickAction, ...(toAgent && agentKey ? { key: agentKey } : {}) })
    )
  const errand = ops != null ? world.config.opsActions[Number(ops)] : undefined
  if (errand && roomId) {
    if (errand.prompt.includes('|')) return prefill(errand.prompt)
    return void once(`hire:${roomId}`, button, () => act('kontoret.hire', { roomId, prompt: errand.prompt }))
  }
  if (focus) return void act('kontoret.focus', { key: focus })
  if (task) {
    const item = queueOf(world).find((q) => q.key === task)?.task
    if (item) await orca.shell?.openExternal(item.url)
    return
  }
  if (run) {
    const target = world.pipelines.flatMap((l) => l.runs).find((r) => r.id === run)
    if (target?.url) await orca.shell?.openExternal(target.url)
    return
  }
  switch (button.dataset.act) {
    case 'close':
      selected = null
      break
    case 'focus':
      if (agentKey) await act('kontoret.focus', { key: agentKey })
      return
    case 'openRoom':
      if (roomId) await act('kontoret.openRoom', { roomId })
      return
    case 'copyResume':
      if (agentKey) await act('kontoret.copyResume', { key: agentKey })
      return
    case 'sendHome':
      confirmHome = true
      break
    case 'sendHomeYes':
      if (agentKey) await once(`home:${agentKey}`, button, () => act('kontoret.sendHome', { key: agentKey }))
      selected = null
      confirmHome = false
      break
    case 'parent':
      if (sel.kind === 'helper') selected = { kind: 'agent', key: sel.parent }
      break
    case 'pbi':
      if (room?.pbi && world.config.adoOrg) await orca.shell?.openExternal(UI.pbiUrl(world.config.adoOrg, room.pbi))
      return
    case 'saveSetup': {
      if (!setup) return
      const f = setup
      const next: KontorConfig = {
        ...world.config,
        adoOrg: f.adoOrg.trim(),
        prProjects: splitList(f.prProjects),
        backlogProject: f.backlogProject.trim(),
        backlogTeam: f.backlogTeam.trim(),
        pipelines: pipelinesFromText(f.pipelines),
        opsFolder: f.opsFolder.trim(),
        opsActions: opsFromText(f.opsActions),
        defaultBase: f.defaultBase.trim(),
        simRepos: splitList(f.simRepos)
      }
      const result = await once('saveSetup', button, () => act('kontoret.saveConfig', next))
      if (!result?.ok) return
      setup = null
      selected = null
      break
    }
    case 'pr':
      if (room?.prUrl) await orca.shell?.openExternal(room.prUrl)
      return
    case 'cleanup':
      confirmCleanup = true
      break
    case 'cleanupYes': {
      if (!roomId) break
      const result = await once(`cleanup:${roomId}`, button, () => act('kontoret.cleanup', { roomId }, 120_000))
      confirmCleanup = false
      if (result?.ok) selected = null
      break
    }
    case 'hire': {
      if (!roomId || pending.has(`hire:${roomId}`)) return
      const prompt = hirePrompt
      await once(`hire:${roomId}`, button, () => act('kontoret.hire', { roomId, prompt }))
      hirePrompt = ''
      selected = null
      break
    }
    case 'newRoom': {
      if (!form.name.trim()) {
        toast('Giv rummet et navn, fx PBI-nummeret.')
        return
      }
      if (pending.has('newRoom')) return
      const input = { repoId: form.repoId, name: form.name, base: form.base, prompt: form.prompt }
      const result = await once('newRoom', button, () => act('kontoret.newRoom', input, 120_000))
      if (!result?.ok) return
      form = freshForm()
      selected = null
      break
    }
    case 'next':
      return act('kontoret.next')
  }
  renderCard(true)
})

const setField = (id: string, value: string) => {
  const el = card.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)
  if (el && el !== document.activeElement) el.value = value
}

// Typing updates the form without redrawing the card, so the cursor stays where it is.
card.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement | HTMLTextAreaElement
  if (setup && el.id.startsWith('cfg-')) {
    setup[el.id.slice(4) as keyof UI.SetupForm] = el.value
    return
  }
  switch (el.id) {
    case 'hire-prompt':
      hirePrompt = el.value
      break
    case 'nr-ref': {
      form.ref = el.value
      // A pasted PR link means a review, a work item link a feature.
      const kind = kindOfRef(el.value)
      if (kind && kind !== form.kind) {
        form.kind = kind
        card.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) => b.classList.toggle('on', b.dataset.kind === kind))
        const label = el.closest('label')?.firstChild
        if (label) label.textContent = kind === 'feature' ? 'PBI-link eller nummer' : 'PR-link eller nummer'
      }
      refreshFormDefaults()
      setField('nr-name', form.name)
      setField('nr-prompt', form.prompt)
      break
    }
    case 'nr-name':
      form.name = el.value
      form.nameEdited = el.value !== ''
      break
    case 'nr-base':
      form.base = el.value
      break
    case 'nr-prompt':
      form.prompt = el.value
      form.promptEdited = el.value !== ''
      break
  }
})
card.addEventListener('change', (e) => {
  const el = e.target as HTMLSelectElement
  if (el.id === 'nr-repo') form.repoId = el.value
})

document.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) return
  if (e.key === 'Escape') {
    selected = null
    menuOpen = false
    renderBar()
    renderCard(true)
  } else if (e.key === 'n') void act('kontoret.next')
})

// ---------- data from the worker ----------

function onEvent(e: OfficeEvent): void {
  const sound = world?.settings.sound
  if (e.type === 'done') {
    live.cheer(e.key, Date.now())
    if (sound) playDone()
  } else if (e.type === 'blocked') {
    if (sound) playKnock()
  } else if (e.type === 'compacted') {
    live.shred(e.key, Date.now())
  } else if (e.type === 'achievement') {
    toast(`★ Ny præstation: ${e.title}`, 6000)
    if (sound) playAchievement()
  } else if (e.type === 'pipelineFailed') {
    toast(`⚠ ${e.lane}: ${e.run} fejlede`, 10_000)
    if (sound) playKnock()
  }
}

orca.plugin.on('kontoret.world', (w) => setWorld(w as World))
orca.plugin.on('kontoret.event', (e) => onEvent(e as OfficeEvent))
request<World>('kontoret.world').then(setWorld, (e) => {
  problem.style.display = 'block'
  problem.textContent = `Orca Agent Tycoon kunne ikke hente data: ${(e as Error)?.message ?? e}`
})
setInterval(() => {
  renderCard(false)
  if (replay) renderBar()
  if (drawerMode === 'day' && dayTab === 'timeline') renderDrawer()
}, 1000)
setInterval(() => {
  if (drawerMode === 'day' && dayTab === 'timeline' && !replay) void loadHistory()
}, 30_000)
requestAnimationFrame(frame)
