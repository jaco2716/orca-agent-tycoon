// Drawing: the disco's furniture, the characters and their dance moves, the party lights, and what
// floats above them. Everything is plain fillRect pixel
// art in logical units; the canvas transform scales it up crisply.
import type { PipelineLane, PipelineRun, Robot } from '../protocol.ts'
import { hash } from '../lib/text.ts'
import type { Actor } from './actors.ts'
import type { DeskCell, Island, Layout, Rect, Station, WallItem } from './layout.ts'
import { BODY, BOOKS, CONFETTI, COWBOY_HAT, GHOST, HATS, ME_PALETTE, MINI, NEON, ROBOT, type Palette } from './sprites.ts'

export class Painter {
  constructor(
    readonly g: CanvasRenderingContext2D,
    readonly scale: number
  ) {}

  px(x: number, y: number, w: number, h: number, c: string): void {
    this.g.fillStyle = c
    this.g.fillRect(Math.round(x), Math.round(y), w, h)
  }

  private font(size: number, weight: number): number {
    const sz = Math.max(size, 9 / this.scale) // never below 9 CSS px
    this.g.font = `${weight} ${sz}px ui-monospace, SFMono-Regular, Menlo, monospace`
    return sz
  }

  text(s: string, x: number, y: number, c: string, size: number, align: CanvasTextAlign = 'left', weight = 600): void {
    this.font(size, weight)
    this.g.fillStyle = c
    this.g.textAlign = align
    this.g.textBaseline = 'top'
    this.g.fillText(s, x, y)
  }

  width(s: string, size: number, weight = 600): number {
    this.font(size, weight)
    return this.g.measureText(s).width
  }

  /** Cuts `s` with an ellipsis so it fits in `max` logical pixels. */
  fit(s: string, max: number, size: number): string {
    if (this.width(s, size) <= max) return s
    let out = s
    while (out.length > 1 && this.width(out + '…', size) > max) out = out.slice(0, -1)
    return out + '…'
  }

  lineHeight(size: number): number {
    return Math.max(size, 9 / this.scale) + 1
  }

  sprite(map: readonly string[], pal: Palette, x: number, y: number, alpha = 1): void {
    if (alpha !== 1) this.g.globalAlpha = alpha
    for (let r = 0; r < map.length; r++) {
      const row = map[r]
      for (let c = 0; c < row.length; c++) {
        const ch = row[c]
        if (ch !== '.' && pal[ch]) this.px(x + c, y + r, 1, 1, pal[ch])
      }
    }
    if (alpha !== 1) this.g.globalAlpha = 1
  }
}

const RUGS = ['#5b8def', '#d97757', '#8e5bd6', '#43a047', '#e0a400', '#2bb3a3', '#ec7fb3', '#607d8b']
export const roomColor = (repo: string) => RUGS[hash(repo) % RUGS.length]

/** 0 at noon, 1 at night: dims the office after hours. */
/** How dark the club is: dim when nobody dances, lit up as the party grows. */
export function darkness(party: number): number {
  return [0.3, 0.2, 0.12, 0.06, 0.03, 0][Math.min(5, party)]
}

export function floor(p: Painter, L: Layout): void {
  for (let y = 24; y < L.H; y += 8) for (let x = 0; x < L.W; x += 8) p.px(x, y, 8, 8, ((x + y) >> 3) % 2 ? '#2a2236' : '#241d2f')
  p.px(0, 24, 10, L.H - 24, 'rgba(255,255,255,0.03)') // the corridor
  p.px(0, L.door.y - 2, 10, 16, '#8e1b1b') // the red carpet at the door
  p.px(1, L.door.y - 1, 8, 14, '#b71c1c')
}

export function wall(p: Painter, L: Layout, t: number, hour: number, minute: number, party: number): void {
  p.px(0, 0, L.W, 22, '#1a1426')
  p.px(0, 20, L.W, 1, '#ff4fd8') // a neon strip along the wall
  p.px(0, 22, L.W, 2, '#100c18')
  for (const item of L.wall) wallItem(p, item, t, hour, minute, party)
}

function wallItem(p: Painter, it: WallItem, t: number, hour: number, minute: number, party: number): void {
  const { x, y, w, h } = it
  const beat = Math.floor(t * 4) % 2
  switch (it.kind) {
    case 'window': {
      // A neon sign; it flickers now and then.
      const on = Math.floor(t * 7) % 23 !== 0
      p.px(x, y, w, h, '#120d1c')
      const c = on ? '#ff4fd8' : '#5a2350'
      p.px(x, y, w, 1, c)
      p.px(x, y + h - 1, w, 1, c)
      p.px(x, y, 1, h, c)
      p.px(x + w - 1, y, 1, h, c)
      p.text('DISKO', x + w / 2, y + 4, on ? '#40c4ff' : '#1e3a4a', 3, 'center', 700)
      break
    }
    case 'books':
      // The bar shelf with bottles.
      p.px(x, y, w, h, '#3e2723')
      for (let s = 0; s < 2; s++) {
        p.px(x + 1, y + 1 + s * 9, w - 2, 8, '#1b120d')
        for (let b = 0; b < Math.floor((w - 3) / 3); b++) {
          const bx = x + 2 + b * 3
          const tall = b % 3 ? 5 : 6
          p.px(bx, y + 2 + s * 9 + (7 - tall), 2, tall, BOOKS[(b + s * 4) % BOOKS.length])
          p.px(bx, y + 1 + s * 9 + (7 - tall), 1, 1, '#eceff1') // the neck
        }
      }
      break
    case 'board': {
      // A neon heart that beats with the music.
      p.px(x, y, w, h, '#120d1c')
      const c = party && beat ? '#ff5252' : '#c2185b'
      const hx = x + Math.floor(w / 2) - 4
      const hy = y + 4
      p.px(hx + 1, hy, 2, 1, c)
      p.px(hx + 5, hy, 2, 1, c)
      p.px(hx, hy + 1, 8, 2, c)
      p.px(hx + 1, hy + 3, 6, 1, c)
      p.px(hx + 2, hy + 4, 4, 1, c)
      p.px(hx + 3, hy + 5, 2, 1, c)
      break
    }
    case 'rack': {
      // A wall speaker; the cones thump while anyone dances.
      p.px(x, y, w, h, '#111017')
      const thump = party && beat ? 1 : 0
      p.px(x + 4, y + 3, 6, 4, '#3a3446')
      p.px(x + 3 - thump, y + 9 - thump, 8 + 2 * thump, 8 + 2 * thump, '#3a3446')
      p.px(x + 6, y + 12, 2, 2, '#77708a')
      break
    }
    case 'charts': {
      // An equaliser: the bars jump higher the bigger the party.
      p.px(x, y, w, h, '#120d1c')
      for (let i = 0; i < Math.floor((w - 4) / 4); i++) {
        const top = Math.min(h - 3, 1 + Math.floor(((Math.sin(t * 9 + i * 1.7) + 1) / 2) * (1 + party * 2)))
        p.px(x + 3 + i * 4, y + h - 2 - top, 3, top, NEON[i % NEON.length])
      }
      break
    }
    case 'clock': {
      p.px(x, y, w, h, '#6d4c41')
      p.px(x + 1, y + 1, w - 2, h - 2, '#f5f1e8')
      const cx = x + w / 2
      const cy = y + h / 2
      const hh = (hour % 12) + minute / 60
      p.g.strokeStyle = '#263238'
      p.g.lineWidth = 0.8
      p.g.beginPath()
      p.g.moveTo(cx, cy)
      p.g.lineTo(cx + Math.sin((hh / 6) * Math.PI) * 2.6, cy - Math.cos((hh / 6) * Math.PI) * 2.6)
      p.g.moveTo(cx, cy)
      p.g.lineTo(cx + Math.sin((minute / 30) * Math.PI) * 4, cy - Math.cos((minute / 30) * Math.PI) * 4)
      p.g.stroke()
      break
    }
  }
}

/** A piece of the sign's status line: text, a CI dot or a letter for comment threads. */
export type Seg = { text: string; color: string } | { icon: 'dot' | 'mail'; color: string }

const SEG_SIZE = 3.2

function segWidth(p: Painter, s: Seg): number {
  return 'icon' in s ? (s.icon === 'dot' ? 3 : 5) : p.width(s.text, SEG_SIZE)
}

/** Draws the segments from `x` until `max`, one space apart; the ones that do not fit are left out. */
function segments(p: Painter, list: readonly Seg[], x: number, y: number, max: number): number {
  const gap = 1.6
  let at = x
  for (const s of list) {
    const w = segWidth(p, s)
    if (at + w > x + max) break
    if (!('icon' in s)) p.text(s.text, at, y, s.color, SEG_SIZE)
    else if (s.icon === 'dot') p.px(at, y + 1.5, 3, 3, s.color)
    else {
      p.px(at, y + 1.5, 5, 4, s.color) // an envelope
      p.px(at + 1, y + 2.5, 1, 1, '#f5f1e8')
      p.px(at + 2, y + 3.5, 1, 1, '#f5f1e8')
      p.px(at + 3, y + 2.5, 1, 1, '#f5f1e8')
    }
    at += w + gap
  }
  return at - gap - x
}

/**
 * Draws a room's rug and sign (repo, room, then PR and git status) with a + beside the room's
 * name for a new Claude, and answers both rectangles for clicks.
 */
export function island(p: Painter, it: Island, label: string, sublabel: string | null, status: readonly Seg[], plusHover: boolean): { sign: Rect; plus: Rect } {
  const col = roomColor(it.room.repo)
  p.g.fillStyle = col + '30'
  p.g.fillRect(it.x, it.y, it.w, it.h)
  p.g.fillStyle = it.room.focused ? col : col + '90'
  const edge = it.room.focused ? 2 : 1
  p.g.fillRect(it.x, it.y, it.w, edge)
  p.g.fillRect(it.x, it.y + it.h - edge, it.w, edge)
  p.g.fillRect(it.x, it.y, edge, it.h)
  p.g.fillRect(it.x + it.w - edge, it.y, edge, it.h)
  const PLUS = 7
  const max = it.w - 10 - PLUS // the + always fits beside the sign
  const top = p.fit(label, max, 4)
  const sub = sublabel ? p.fit(sublabel, max, 3.4) : null
  const statusW = Math.min(max, status.reduce((n, s) => n + segWidth(p, s) + 1.6, 0))
  const sw = Math.ceil(Math.max(p.width(top, 4), sub ? p.width(sub, 3.4) : 0, statusW)) + 5
  const subY = it.y + 2.5 + p.lineHeight(4)
  const statusY = subY + (sub ? p.lineHeight(3.4) : 0)
  const sh = statusY - it.y - 2 + (status.length ? p.lineHeight(SEG_SIZE) : 0) + 0.5
  p.px(it.x + 3, it.y + 2, sw, sh, '#f5f1e8')
  p.px(it.x + 3, it.y + 2 + sh, sw, 1, 'rgba(0,0,0,0.2)')
  p.text(top, it.x + 5, it.y + 2.5, '#263238', 4)
  if (sub) p.text(sub, it.x + 5, subY, '#607d8b', 3.4)
  if (status.length) segments(p, status, it.x + 5, statusY, max)
  // The + for a new Claude, level with the room's name.
  const plus = { x: it.x + 5 + sw, y: Math.round(sub ? subY : it.y + 2), w: PLUS, h: PLUS }
  p.px(plus.x, plus.y, PLUS, PLUS, plusHover ? '#66bb6a' : '#43a047')
  p.px(plus.x, plus.y + PLUS, PLUS, 1, 'rgba(0,0,0,0.25)')
  p.px(plus.x + 3, plus.y + 1, 1, 5, '#ffffff')
  p.px(plus.x + 1, plus.y + 3, 5, 1, '#ffffff')
  return { sign: { x: it.x + 3, y: it.y + 2, w: sw, h: sh }, plus }
}

/** Packed moving boxes in a room whose PR is merged or whose PBI is Done. */
export function movingBoxes(p: Painter, it: Island): void {
  const x = it.x + it.w - 22
  const y = it.y + it.h - 16
  const crate = (bx: number, by: number) => {
    p.px(bx, by, 9, 6, '#c8a165')
    p.px(bx, by, 9, 1, '#e0bf86')
    p.px(bx + 4, by, 1, 6, '#a07a42') // tape
  }
  crate(x, y + 7)
  crate(x + 10, y + 7)
  crate(x + 5, y + 1)
}

/** A letter in a character's hand: someone wrote on the room's PR and waits for an answer. */
export function letter(p: Painter, x: number, y: number, t: number): void {
  const lift = Math.floor(t * 2) % 2
  p.px(x + 6, y + 5 - lift, 5, 4, '#ffffff')
  p.px(x + 6, y + 5 - lift, 5, 1, '#b0bec5')
  p.px(x + 8, y + 6 - lift, 1, 1, '#d64545') // the seal
}

/** A desk; `free` (for a moment, while someone moves desk) leaves out the screen. */
/** A room's table: dark top with the room's colour glowing underneath, an ice bucket with bottles, and glasses. */
export function table(p: Painter, r: Rect, color: string): void {
  p.px(r.x, r.y + r.h, r.w, 1, 'rgba(0,0,0,0.35)')
  p.px(r.x, r.y, r.w, r.h, '#3b2f4f')
  p.px(r.x, r.y, r.w, 1, '#6d5a8f')
  p.px(r.x, r.y + r.h - 1, r.w, 1, color)
  const bx = r.x + r.w - 8 // the ice bucket at the far end, clear of the seats behind
  p.px(bx + 1, r.y - 7, 1, 5, '#2e7d32')
  p.px(bx + 1, r.y - 8, 1, 1, '#ffd54f')
  p.px(bx + 4, r.y - 6, 1, 4, '#4e342e')
  p.px(bx + 4, r.y - 7, 1, 1, '#eceff1')
  p.px(bx, r.y - 3, 7, 6, '#b0bec5')
  p.px(bx, r.y - 3, 7, 1, '#e1f5fe')
  p.px(bx + 1, r.y - 2, 1, 4, '#eceff1')
  p.px(r.x + 2, r.y - 1, 2, 2, '#81d4fa')
  p.px(r.x + 5, r.y - 1, 2, 2, '#ffcc80')
}

/** A seat: a velvet chair back behind the row at the back, a cushion under the row in front. */
export function seat(p: Painter, c: DeskCell, color: string): void {
  if (c.index % 2 === 0) {
    p.px(c.x - 2, c.y + 1, 12, 10, '#2b1f3a')
    p.px(c.x - 1, c.y + 2, 10, 8, `${color}88`)
  } else p.px(c.x - 1, c.y + 7, 10, 3, `${color}88`)
}

/** The dance floor: LED tiles that light up while anyone dances, the pole, and speakers once four dance. */
export function danceFloor(p: Painter, L: Layout, party: number, t: number): void {
  const d = L.dance
  const beat = Math.floor(t * 2)
  for (let j = 0; j * 6 < d.h - 2; j++)
    for (let i = 0; d.x + 15 + i * 6 < d.x + d.w - 16; i++) {
      const tx = d.x + 15 + i * 6
      const ty = d.y + 1 + j * 6
      p.px(tx, ty, 5, 5, '#2e2540')
      const lit = party > 0 && ((i + j + beat) % 4 === 0 || (party >= 3 && (i * 3 + j + beat) % 5 === 0))
      if (lit) p.px(tx + 1, ty + 1, 3, 3, NEON[(i + j * 2 + beat) % NEON.length])
    }
  const pole = L.facilities.pole
  if (pole) {
    p.px(pole.x - 2, pole.y + pole.h - 1, 6, 2, '#757575')
    p.px(pole.x, pole.y, 2, pole.h, '#cfd8dc')
    p.px(pole.x, pole.y, 1, pole.h, '#ffffff')
    p.px(pole.x - 1, pole.y, 4, 1, '#9e9e9e')
  }
  if (party >= 4) for (const s of d.speakers) speaker(p, s, t)
}

function speaker(p: Painter, s: Rect, t: number): void {
  const thump = Math.floor(t * 4) % 2
  p.px(s.x, s.y, s.w, s.h, '#151018')
  p.px(s.x, s.y, s.w, 1, '#4a3d5e')
  p.px(s.x + 3, s.y + 3, 6, 5, '#3a3446')
  p.px(s.x + 2 - thump, s.y + 12 - thump, 8 + 2 * thump, 9 + 2 * thump, '#3a3446')
  p.px(s.x + 5, s.y + 15, 2, 2, '#8a82a0')
}

/** The disco ball, drawn among the dancers by depth so those in front of it stay visible. */
export function discoBall(p: Painter, L: Layout, t: number): void {
  const { x, y } = L.dance.ball
  p.px(x - 3, y, 7, 7, '#b0bec5')
  for (let k = 0; k < 9; k++) p.px(x - 3 + (k % 3) * 2 + ((k + Math.floor(t * 4)) % 2), y + Math.floor(k / 3) * 2, 1, 1, '#ffffff')
}

/**
 * The party, by how many agents work at once: coloured spotlights from one, the disco ball from two,
 * lasers from three and confetti from five (the speakers come at four, with the floor).
 */
export function partyLights(p: Painter, L: Layout, party: number, t: number): void {
  if (party <= 0) return
  const d = L.dance
  const g = p.g
  g.save()
  g.globalCompositeOperation = 'lighter'
  for (let i = 0; i < Math.min(3, party + 1); i++) {
    const sx = d.x + d.w / 2 + Math.sin(t * (0.7 + i * 0.3) + i * 2) * (d.w / 2 - 20)
    const sy = d.y + d.h / 2 + Math.cos(t * (0.9 + i * 0.2) + i) * (d.h / 2 - 8)
    const grad = g.createRadialGradient(sx, sy, 0, sx, sy, 16)
    grad.addColorStop(0, `${NEON[i]}55`)
    grad.addColorStop(1, `${NEON[i]}00`)
    g.fillStyle = grad
    g.fillRect(sx - 16, sy - 16, 32, 32)
  }
  if (party >= 3) {
    // Lasers from the DJ booth, sweeping over the floor.
    const r = L.reception
    const ox = r.x + r.w / 2
    const oy = r.y + r.h
    g.lineWidth = 0.6
    for (let i = 0; i < 4; i++) {
      g.strokeStyle = ['#00e676cc', '#ff4fd8cc', '#40c4ffcc', '#ffea00cc'][i]
      g.beginPath()
      g.moveTo(ox, oy)
      g.lineTo(d.x + d.w / 2 + Math.sin(t * 1.3 + i * 1.6) * (d.w / 2), d.y + d.h)
      g.stroke()
    }
  }
  g.restore()
  if (party >= 2) {
    // The light the disco ball scatters over the floor (the ball itself is drawn with the dancers).
    for (let k = 0; k < 14; k++) {
      const a = t * 0.8 + (k * Math.PI * 2) / 14
      const sx = d.x + d.w / 2 + Math.cos(a) * (d.w / 2 - 18) * ((k % 3) + 1) / 3
      const sy = d.y + d.h / 2 + Math.sin(a) * (d.h / 2 - 4) * (((k + 1) % 3) + 1) / 3
      p.px(sx, sy, 1, 1, k % 4 ? '#ffffff' : NEON[k % NEON.length])
    }
  }
  if (party >= 5) {
    for (let k = 0; k < 36; k++) {
      const cx = d.x + 14 + ((k * 37) % Math.max(1, d.w - 28))
      const cy = d.y + ((t * 18 + k * 13) % d.h)
      p.px(cx + Math.round(Math.sin(t * 3 + k)), cy, 1, 2, CONFETTI[k % CONFETTI.length])
    }
  }
}

/** Your desk: papers for PRs and decisions, and a counter for agents waiting (red) or done and unseen (amber). */
/** Your DJ booth: two turntables and a mixer, song requests for PRs and decisions, and a counter for agents waiting (red) or done and unseen (amber). */
export function reception(p: Painter, L: Layout, waiting: number, turn: number, prTasks: number, party: number, t: number): void {
  const r = L.reception
  p.g.fillStyle = 'rgba(255,79,216,0.12)'
  p.g.fillRect(r.queue[r.queue.length - 1].x - 4, r.y - 14, r.x + r.w - r.queue[r.queue.length - 1].x + 8, 30)
  p.px(r.x, r.y - 2, r.w, 2, '#2b2238')
  p.px(r.x, r.y, r.w, r.h, '#141019')
  p.px(r.x, r.y + r.h - 1, r.w, 1, party ? NEON[Math.floor(t * 4) % NEON.length] : '#ff4fd8')
  p.text('DJ-PULT', r.x + r.w / 2, r.y + 2.2, '#ffffff', 3.4, 'center')
  const spin = Math.floor(t * 10)
  for (const tx of [r.x + 3, r.x + r.w - 12]) {
    p.px(tx, r.y - 5, 9, 3, '#0d0d0d')
    p.px(tx + 1 + (party ? spin % 7 : 3), r.y - 4, 1, 1, '#ff5252')
  }
  const cx = r.x + Math.floor(r.w / 2)
  p.px(cx - 6, r.y - 5, 12, 3, '#37474f')
  for (let i = 0; i < 3; i++) p.px(cx - 4 + i * 3, r.y - 5 + (party ? (spin + i) % 2 : 1), 1, 2, NEON[i])
  // Song requests: one slip per PR or decision (at most six).
  for (let i = 0; i < Math.min(6, prTasks); i++) p.px(r.x + 15 + (i % 2), r.y - 3 - i, 7, 1, i % 2 ? '#eceff1' : '#ffffff')
  if (prTasks) p.text(String(prTasks), r.x + 24, r.y - 8.5, '#40c4ff', 4.4, 'left', 700)
  if (waiting + turn) {
    const color = waiting ? (Math.floor(t * 2) % 2 ? '#e53935' : '#d64545') : '#c88a00'
    p.px(r.x + r.w - 4, r.y - 14, 10, 10, color)
    p.text(String(waiting + turn), r.x + r.w + 1, r.y - 13, '#ffffff', 5.6, 'center', 700)
  }
}

/** You, the DJ, with headphones; you bob to the beat while anyone dances. */
export function me(p: Painter, L: Layout, party: number, t: number): void {
  const { x, y } = L.reception.me
  const dy = party && Math.floor(t * 4) % 2 ? -1 : 0
  p.sprite(BODY, ME_PALETTE, x, y + dy)
  p.px(x, y + dy, 8, 1, '#212121')
  p.px(x - 1, y + 2 + dy, 2, 3, '#212121')
  p.px(x + 7, y + 2 + dy, 2, 3, '#212121')
  if (party >= 3 && Math.floor(t * 2) % 2) p.px(x + 8, y - 1 + dy, 1, 5, ME_PALETTE.s) // a hand in the air
}

export function loungeBack(p: Painter, L: Layout): void {
  const lg = L.lounge
  p.g.fillStyle = 'rgba(124,77,255,0.12)'
  p.g.fillRect(lg.x, lg.y, lg.w, lg.h)
  p.text('Lounge', lg.x + 3, lg.y + 2, '#e1bee7', 3.8)
  for (const s of lg.sofas) p.px(s.x, s.y, s.w, 7, '#7b4fa0')
}

export function sofaFront(p: Painter, s: Rect): void {
  p.px(s.x, s.y + 7, s.w, 6, '#9265b8')
  p.px(s.x - 3, s.y + 3, 4, 10, '#6a4290')
  p.px(s.x + s.w - 1, s.y + 3, 4, 10, '#6a4290')
}

/** The bar, where finished agents get a drink: a counter, a tap and a neon sign. */
export function bar(p: Painter, m: Rect, t: number): void {
  p.px(m.x - 3, m.y + 7, m.w + 6, m.h - 7, '#3b2f4f')
  p.px(m.x - 3, m.y + 7, m.w + 6, 1, '#6d5a8f')
  p.px(m.x + 2, m.y + 1, 2, 6, '#b0bec5')
  p.px(m.x + 1, m.y + 1, 4, 1, '#eceff1')
  p.px(m.x + 7, m.y + 4, 2, 3, '#81d4fa')
  p.text('BAR', m.x + m.w / 2, m.y - 5, Math.floor(t * 7) % 29 ? '#ff4fd8' : '#5a2350', 3, 'center', 700)
}

export function plant(p: Painter, r: Rect): void {
  p.px(r.x, r.y + 8, r.w, 6, '#8d6e63')
  p.px(r.x - 2, r.y, 4, 8, '#43a047')
  p.px(r.x + 2, r.y - 3, 4, 11, '#2e7d32')
  p.px(r.x + 5, r.y + 1, 4, 7, '#66bb6a')
}

export function outsideArea(p: Painter, L: Layout): void {
  const o = L.outside
  if (!o) return
  p.g.fillStyle = 'rgba(144,164,174,0.15)'
  p.g.fillRect(o.x, o.y, o.w, o.h)
  for (let x = o.x; x < o.x + o.w; x += 4) {
    p.px(x, o.y, 2, 1, '#90a4ae')
    p.px(x, o.y + o.h - 1, 2, 1, '#90a4ae')
  }
  p.text('Udenfor Orca · VS Code og terminal', o.x + 3, o.y + 2, '#c5b8e6', 3.6)
}

export function cafeTable(p: Painter, r: Rect): void {
  p.px(r.x, r.y, r.w, r.h, '#795548')
  p.px(r.x + r.w / 2 - 1, r.y + r.h, 2, 6, '#5d4037')
  p.px(r.x + 2, r.y - 4, 9, 4, '#b0bec5')
  p.px(r.x + 3, r.y - 3, 7, 2, '#e3f2fd')
}

export function robots(p: Painter, L: Layout, list: readonly Robot[], now: number, t: number): void {
  const area = L.robots
  if (!area) return
  p.g.fillStyle = 'rgba(120,144,156,0.15)'
  p.g.fillRect(area.x, area.y, area.w, area.h)
  p.text('Automatik', area.x + 3, area.y + 2, '#c5b8e6', 3.6)
  list.forEach((r, i) => {
    const at = area.spots[i]
    if (!at) return
    const bob = r.enabled ? Math.floor(t * 2 + i) % 2 : 0
    const pal = r.enabled
      ? { a: Math.floor(t * 3) % 2 ? '#ff5252' : '#ffeb3b', m: '#b0bec5', E: '#29b6f6', b: '#78909c' }
      : { a: '#616161', m: '#9e9e9e', E: '#616161', b: '#757575' }
    p.sprite(ROBOT, pal, at.x, at.y - bob)
    const label = r.enabled && r.nextRunAt ? countdown(r.nextRunAt - now) : 'slukket'
    p.text(p.fit(label, 22, 3), at.x + 4, at.y + 11, '#ddd3f2', 3, 'center')
  })
}

/** Under a bot's station: its name, and when its automations run next. */
export function botLabel(p: Painter, st: Station, name: string, runs: readonly Robot[], now: number): void {
  p.text(p.fit(name, st.w, 3), st.x + st.w / 2, st.y + 15.5, '#ddd3f2', 3, 'center')
  if (!runs.length) return
  const next = Math.min(...runs.filter((r) => r.enabled && r.nextRunAt).map((r) => r.nextRunAt!))
  const text = Number.isFinite(next) ? `næste ${countdown(next - now)}` : 'slukket'
  p.text(p.fit(text, st.w, 3), st.x + st.w / 2, st.y + 20.5, '#a99bc9', 3, 'center')
}

/** A bot's desk, drawn in front of it, with a small screen showing what it does. */
export function botDesk(p: Painter, st: Station, screen: 'off' | 'work' | 'blocked' | 'waiting', t: number): void {
  const sx = st.x + st.w - 9
  p.px(sx, st.y + 3, 8, 6, '#20242e')
  p.px(sx + 1, st.y + 4, 6, 4, { off: '#151a24', work: '#12331f', blocked: '#3a1414', waiting: '#3a3012' }[screen])
  if (screen === 'work') for (let i = 0; i < 2; i++) p.px(sx + 2, st.y + 5 + i * 2, 1 + ((Math.floor(t * 6) + i * 3) % 4), 1, '#7cfc9a')
  if (screen === 'blocked' && Math.floor(t * 3) % 2) p.px(sx + 3, st.y + 5, 2, 2, '#ff6b6b')
  p.px(st.x, st.y + 9, st.w, 3, '#a57d52')
  p.px(st.x, st.y + 12, st.w, 2, '#7a5a3a')
}

const BOX: Record<PipelineRun['status'], string> = {
  queued: '#90a4ae',
  running: '#ffb300',
  succeeded: '#43a047',
  failed: '#e53935',
  canceled: '#9e9e9e'
}

/** Builds and deploys as boxes on conveyor belts: running ones ride along, finished ones wait at the end. */
export function pipelines(p: Painter, L: Layout, lanes: readonly PipelineLane[], t: number): void {
  const area = L.pipelines
  if (!area) return
  p.g.fillStyle = 'rgba(96,125,139,0.14)'
  p.g.fillRect(area.x, area.y, area.w, area.h)
  p.text('Pipelines', area.x + 3, area.y + 2, '#c5b8e6', 3.6)
  lanes.forEach((lane, i) => {
    const r = area.lanes[i]
    if (!r) return
    const labelW = Math.min(46, Math.floor(r.w * 0.3))
    p.text(p.fit(lane.name, labelW - 2, 3.2), r.x, r.y + 1.5, '#ddd3f2', 3.2)
    const bx = r.x + labelW
    const bw = r.w - labelW
    const moving = lane.runs.some((run) => run.status === 'running')
    p.px(bx, r.y + 5, bw, 3, '#37474f')
    const shift = moving ? Math.floor(t * 8) % 6 : 0
    for (let x = bx + shift; x < bx + bw - 2; x += 6) p.px(x, r.y + 6, 2, 1, '#78909c')
    p.px(bx - 1, r.y + 4, 2, 5, '#263238') // the rollers
    p.px(bx + bw - 1, r.y + 4, 2, 5, '#263238')
    let finished = 0
    let queued = 0
    lane.runs.forEach((run, k) => {
      const x =
        run.status === 'running'
          ? bx + 3 + ((Math.floor(t * 6) + k * 17) % Math.max(1, bw - 22))
          : run.status === 'queued'
            ? bx + 3 + queued++ * 8
            : bx + bw - 10 - finished++ * 8
      const blink = run.status === 'failed' && Math.floor(t * 2) % 2
      p.px(x, r.y, 7, 5, blink ? '#ff8a80' : BOX[run.status])
      p.px(x, r.y, 7, 1, 'rgba(255,255,255,0.4)')
      p.px(x + 3, r.y, 1, 5, 'rgba(0,0,0,0.18)') // tape
      if (run.status === 'failed') {
        p.px(x + 3, r.y + 1, 1, 2, '#ffffff')
        p.px(x + 3, r.y + 4, 1, 1, '#ffffff')
      }
    })
  })
}

function countdown(ms: number): string {
  if (ms <= 0) return 'nu'
  const m = Math.round(ms / 60000)
  return m < 60 ? `${m} min` : `${Math.round(m / 60)} t`
}

export interface PersonExtras {
  level: number
  trophy: boolean
  contextPct: number | null
  alpha: number
  /** The guest's grey cowboy hat instead of a level hat. */
  cowboy?: boolean
}

export function person(p: Painter, a: Actor, t: number, extra: PersonExtras): void {
  const x0 = Math.round(a.x)
  const y = Math.round(a.y)
  const f = Math.floor(t * 8) % 2
  const beat = Math.floor(t * 4) % 2 // the dance tempo
  if (a.pose === 'ghost') {
    const bob = Math.round(Math.sin(t * 2 + x0) * 1.5)
    p.sprite(GHOST, { g: '#eceff1', E: '#455a64', o: '#90a4ae' }, x0, y + bob, 0.55)
    return
  }
  if (a.pose === 'worm') return worm(p, a.palette, x0, y, t, extra.alpha)
  let m = [...BODY]
  let dy = 0
  let dx = 0
  const armsFree = ['lean', 'cheer', 'sleep', 'hands', 'disco', 'pole', 'clap', 'robot', 'twirl', 'split'].includes(a.pose)
  if (armsFree) m[8] = '..tttt..'
  switch (a.pose) {
    case 'walk':
    case 'moonwalk':
      if (f) {
        m[10] = '.p....p.'
        m[11] = '.k....k.'
      }
      if (a.pose === 'moonwalk') dx = Math.round(Math.sin(t * 1.6) * 4)
      break
    case 'type':
      m[8] = Math.floor(t * 10) % 2 ? '.stttts.' : 's.tttt.s'
      break
    case 'wave':
      m[8] = 's.tttt..'
      break
    case 'sleep':
      m[3] = '.ssssss.'
      dy = 1
      break
    case 'cheer':
      dy = f ? -2 : 0
      break
    case 'hands':
    case 'clap':
      dy = beat ? -1 : 0
      break
    case 'dance':
      dx = beat ? 1 : -1
      m[8] = beat ? 's.tttt..' : '..tttt.s'
      break
    case 'pole':
      dy = -Math.abs(Math.round(Math.sin(t * 2) * 2))
      break
    case 'split':
      m = m.slice(0, 9) // the legs go out sideways, below
      dy = 3
      break
    case 'spin':
      // A headspin: upside down, the legs scissoring in the air.
      m = [...m].reverse()
      m[0] = beat ? 'k......k' : '..k..k..'
      m[1] = beat ? '.p....p.' : '..p..p..'
      break
    case 'twirl':
      if (beat) {
        m[2] = '.hhhhhh.' // the back of the head
        m[3] = '.hhhhhh.'
      }
      break
  }
  p.sprite(m, a.palette, x0 + dx, y + dy, extra.alpha)
  const x = x0 + dx
  const s = a.palette.s
  switch (a.pose) {
    case 'wave':
      p.px(x + 8, y + 3 - (Math.floor(t * 5) % 2), 1, 5, s)
      break
    case 'cheer':
      p.px(x - 1, y + 2 + dy, 1, 5, s)
      p.px(x + 8, y + 2 + dy, 1, 5, s)
      break
    case 'hands':
      p.px(x - 1, y - 1 + dy, 1, 6, s)
      p.px(x + 8, y - 1 + dy, 1, 6, s)
      break
    case 'lean':
      p.px(x, y + 1, 1, 4, s)
      p.px(x + 7, y + 1, 1, 4, s)
      break
    case 'robot':
      if (beat) {
        p.px(x - 3, y + 7, 3, 1, s)
        p.px(x + 8, y + 7, 1, 3, s)
      } else {
        p.px(x + 8, y + 7, 3, 1, s)
        p.px(x - 1, y + 7, 1, 3, s)
      }
      break
    case 'split':
      p.px(x - 4, y + 11, 16, 1, a.palette.p)
      p.px(x - 5, y + 11, 1, 1, a.palette.k)
      p.px(x + 12, y + 11, 1, 1, a.palette.k)
      if (beat) {
        p.px(x - 1, y + dy + 1, 1, 5, s)
        p.px(x + 8, y + dy + 1, 1, 5, s)
      } else {
        p.px(x - 3, y + dy + 7, 3, 1, s)
        p.px(x + 8, y + dy + 7, 3, 1, s)
      }
      break
    case 'disco':
      if (beat) {
        p.px(x + 8, y + 3, 1, 2, s) // pointing up at the disco ball
        p.px(x + 9, y + 1, 1, 2, s)
        p.px(x - 1, y + 8, 1, 1, s)
      } else {
        p.px(x + 8, y + 8, 1, 1, s)
        p.px(x + 9, y + 9, 1, 1, s)
        p.px(x - 1, y + 3, 1, 2, s)
        p.px(x - 2, y + 1, 1, 2, s)
      }
      break
    case 'pole':
      p.px(x + 8, y - 1 + dy, 1, 6, s) // a hand high on the pole
      if (beat) p.px(x - 3, y + 9 + dy, 3, 1, a.palette.p) // and a leg out
      break
    case 'clap':
      if (beat) p.px(x + 3, y + 5 + dy, 2, 2, s)
      else {
        p.px(x, y + 6 + dy, 1, 1, s)
        p.px(x + 7, y + 6 + dy, 1, 1, s)
      }
      break
    case 'twirl':
      p.px(beat ? x - 2 : x + 8, y + 7, 2, 1, s)
      break
    case 'spin':
      p.px(x + 1, y + 12, 1, 1, s) // hands on the floor
      p.px(x + 6, y + 12, 1, 1, s)
      break
    case 'coffee':
      // A cocktail with a straw.
      p.px(x + 7, y + 5, 3, 1, '#81d4fa')
      p.px(x + 8, y + 6, 1, 2, '#b0bec5')
      p.px(x + 7, y + 8, 3, 1, '#b0bec5')
      p.px(x + 9, y + 3, 1, 2, '#ef5350')
      if (f) p.px(x + 8, y + 4, 1, 1, '#ffd54f')
      break
    case 'clipboard':
      p.px(x + 6, y + 6, 3, 4, '#8d6e63')
      p.px(x + 6, y + 7, 3, 2, '#ffffff')
      break
    default:
      break
  }
  if (a.pose !== 'spin') {
    if (extra.cowboy) p.sprite(COWBOY_HAT.rows, COWBOY_HAT.colors, x - 1, y + dy - 2)
    else {
      const hat = HATS[extra.level]
      if (hat) p.sprite(hat.rows, hat.colors, x, y + dy - hat.rows.length + 2)
    }
  }
  if (extra.trophy) {
    p.px(x + 9, y - 1, 3, 2, '#ffca28')
    p.px(x + 10, y + 1, 1, 1, '#ffca28')
    p.px(x + 9, y + 2, 3, 1, '#ffb300')
  }
}

/** The worm: flat on the floor, a wave running from the feet to the head. */
function worm(p: Painter, pal: Palette, x: number, y: number, t: number, alpha: number): void {
  if (alpha !== 1) p.g.globalAlpha = alpha
  for (let i = 0; i < 12; i++) {
    const lift = Math.round(Math.max(0, Math.sin(t * 7 - i * 0.8)) * 2)
    const color = i < 2 ? pal.k : i < 5 ? pal.p : i < 9 ? pal.t : pal.s
    p.px(x - 2 + i, y + 8 - lift, 1, 3, color)
    if (i >= 9) p.px(x - 2 + i, y + 7 - lift, 1, 1, pal.h)
    if (i === 10) p.px(x - 2 + i, y + 9 - lift, 1, 1, pal.E)
  }
  if (alpha !== 1) p.g.globalAlpha = 1
}

export function helper(p: Painter, a: Actor, t: number): void {
  const x = Math.round(a.x)
  const y = Math.round(a.y) - (a.pose === 'dance' && Math.floor(t * 4) % 2 ? 1 : 0)
  const m = [...MINI]
  if (a.pose === 'walk' && Math.floor(t * 8) % 2) {
    m[6] = 'p....p'
    m[7] = 'k....k'
  }
  p.sprite(m, a.palette, x, y, a.helper?.background ? 0.75 : 1)
  if (a.pose === 'dance') p.px(x + 6, y + 1, 1, 3, a.palette.s) // a hand in the air
}

/** Left edge for a box of width `w` centred on `cx`, kept inside the office (`W` wide). */
const inside = (cx: number, w: number, W: number) => Math.round(Math.max(1, Math.min(W - w - 1, cx - w / 2)))

export function bubble(p: Painter, x: number, y: number, text: string, color: string, t: number, W: number): void {
  const by = Math.round(y - 11 + Math.sin(t * 4) * 0.8)
  const w = Math.max(10, Math.ceil(p.width(text, 6.2, 700)) + 4)
  const bx = inside(x + 4, w, W) // the box stays inside; the tail keeps pointing at the character
  p.px(bx - 1, by - 1, w + 2, 9, '#1b1b1b')
  p.px(bx, by, w, 7, '#ffffff')
  p.px(x + 3, by + 7, 2, 1, '#ffffff')
  p.px(x + 3, by + 8, 2, 1, '#1b1b1b')
  p.text(text, bx + w / 2, by + 0.2, color, 6.2, 'center', 700)
}

export function zzz(p: Painter, x: number, y: number, t: number): void {
  for (let i = 0; i < 3; i++) {
    const ph = (t * 0.6 + i / 3) % 1
    p.text('z', x + 6 + ph * 5, y - 1 - ph * 9, `rgba(91,141,239,${(1 - ph).toFixed(2)})`, 2.5 + ph * 2.5, 'left', 700)
  }
}

export function confetti(p: Painter, x: number, y: number, t: number): void {
  for (let i = 0; i < 9; i++) {
    const ph = (t * 1.4 + i / 9) % 1
    p.px(x + 4 + Math.cos(i * 2.4) * ph * 10, y - 1 - ph * 8 + ph * ph * 10, 1, 1, CONFETTI[i % CONFETTI.length])
  }
}

export function smoke(p: Painter, x: number, y: number, t: number): void {
  for (let i = 0; i < 4; i++) {
    const ph = (t * 0.7 + i / 4) % 1
    p.px(x + 2 + Math.sin(ph * 6 + i) * 2, y - 2 - ph * 9, 2, 2, `rgba(97,97,97,${(0.7 * (1 - ph)).toFixed(2)})`)
  }
}

export function shredder(p: Painter, x: number, y: number, t: number): void {
  p.px(x + 10, y + 7, 6, 5, '#455a64')
  for (let i = 0; i < 3; i++) {
    const ph = (t * 2 + i / 3) % 1
    p.px(x + 11 + i, y - 2 + ph * 9, 2, 2, '#ffffff')
  }
}

export function puff(p: Painter, cx: number, cy: number, ph: number): void {
  const r = 1 + ph * 5
  p.g.fillStyle = `rgba(255,255,255,${Math.max(0, 1 - ph).toFixed(2)})`
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    p.g.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), 1, 1)
  }
}

export function contextBar(p: Painter, x: number, y: number, pct: number, t: number): void {
  p.px(x, y - 3, 8, 1, 'rgba(0,0,0,0.35)')
  p.px(x, y - 3, Math.max(1, Math.round(8 * Math.min(1, pct))), 1, pct > 0.8 ? '#e53935' : pct > 0.6 ? '#f5a623' : '#43a047')
  if (pct > 0.8 && Math.floor(t * 2) % 2) p.px(x + 8, y + 2, 1, 2, '#4fc3f7') // a drop of sweat
}

/** A name tag under a character, kept inside the office so it never runs off the panel's edges. */
export function tag(p: Painter, text: string, cx: number, y: number, L: { W: number; H: number }): void {
  const w = Math.ceil(p.width(text, 3.4)) + 4
  const h = p.lineHeight(3.4) + 1
  const x = inside(cx, w, L.W)
  const top = Math.min(y, L.H - h - 1)
  p.px(x, top, w, h, 'rgba(18,20,28,0.88)')
  p.text(text, x + w / 2, top + 0.8, '#ffffff', 3.4, 'center')
}

export function night(p: Painter, L: Layout, level: number): void {
  if (level <= 0) return
  p.g.fillStyle = `rgba(8,4,20,${level.toFixed(2)})`
  p.g.fillRect(0, 0, L.W, L.H)
}
