// Where everything stands. The disco is a stack of bands that fits any panel width: the back wall with
// the bar shelf and neon, one table per workspace with a seat per agent, your DJ booth, the dance floor
// in front of it, the lounge, and corners for sessions outside Orca and for automations. Characters walk
// along horizontal lanes and a corridor down the left edge.
import type { Room } from '../protocol.ts'
import type { Activity } from '../lib/tools.ts'

export type Point = { x: number; y: number }
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}
/** Where a character stands (its top-left), and the way out to its lane. */
export interface Spot extends Point {
  id: string
  lane: number
  /** Waypoints from the spot out to its lane; the last one is on the lane. */
  exit: Point[]
}
export interface DeskCell extends Point {
  roomId: string
  index: number
  seat: Spot
}
export interface Island extends Rect {
  room: Room
  /** One seat per agent, around the room's tables: behind them and in front, by turns. */
  cells: DeskCell[]
  tables: Rect[]
}
export type WallKind = 'window' | 'books' | 'board' | 'rack' | 'charts' | 'clock'
export interface WallItem extends Rect {
  kind: WallKind
}
/** Where working agents dance: the pole, or anywhere else on the dance floor. */
export type FacilityKind = 'pole' | 'floor'
export interface Facility extends Rect {
  kind: FacilityKind
  spots: Spot[]
}

/** An Orca bot's station under Automatik: a small desk with a seat per agent of the bot. */
export interface Station extends Rect {
  roomId: string
  seats: Spot[]
}

export interface Layout {
  W: number
  H: number
  corridorX: number
  lanes: number[]
  wall: WallItem[]
  islands: Island[]
  facilities: Partial<Record<FacilityKind, Facility>>
  /** Your DJ booth: the queue to its left, you behind it, and a place beside it for a coordinator. */
  reception: Rect & { queue: Spot[]; me: Point; host: Spot }
  /** In front of the booth: speakers at the sides, the disco ball, and a place kept for the guest. */
  dance: Rect & { speakers: Rect[]; ball: Point; guest: Spot }
  lounge: Rect & { sofas: Rect[]; seats: Spot[]; coffee: Spot[]; ghosts: Spot[]; machine: Rect; plant: Rect }
  outside: (Rect & { tables: Rect[]; seats: Spot[] }) | null
  /** One conveyor belt per pipeline: a label, then the belt. */
  pipelines: (Rect & { lanes: Rect[] }) | null
  /** Bot stations first, then the automations without a bot as robots. */
  robots: (Rect & { spots: Point[]; stations: Station[] }) | null
  door: Spot
}

export interface LayoutNeeds {
  /** Desks per room id: one per agent. */
  desks: ReadonlyMap<string, number>
  queue: number
  lounge: number
  sleepers: number
  ghosts: number
  outside: number
  pipelines: number
  /** Automations shown as robots: those not run by a bot on the floor. */
  robots: number
}

export const CORRIDOR_X = 1
const LEFT = 11
const SEAT_W = 12
/** One table with its two rows of seats. */
const TABLE_BLOCK = 26
const DANCE_H = 48
const WALL_LANE = 26
/** A room's header: its three-line sign, with room above the desks for a speech bubble. */
const HEAD = 27
/** The floor of a room nobody sits in: enough for its moving boxes. */
const EMPTY_H = 12
const LANE_H = 10
const STATION_W = 52
const ROBOT_W = 24

/** Hung on the back wall: width, height, top. */
const WALL_SIZE: Record<WallKind, [number, number, number]> = {
  window: [26, 15, 4],
  books: [22, 19, 2],
  board: [28, 16, 3],
  rack: [14, 20, 2],
  charts: [22, 16, 3],
  clock: [12, 12, 5]
}
const WALL_ORDER: WallKind[] = ['window', 'books', 'board', 'rack', 'charts', 'window', 'clock']
/** What goes first when the panel is narrow. */
const DROP_ORDER: WallKind[] = ['clock', 'window', 'charts', 'board']

export function computeLayout(rooms: readonly Room[], needs: LayoutNeeds, W: number): Layout {
  const lanes = [WALL_LANE]
  const facilities: Layout['facilities'] = {}

  // The back wall with the bar shelf, neon and speakers; what does not fit goes.
  const kinds = [...WALL_ORDER]
  const width = (list: WallKind[]) => list.reduce((n, k) => n + WALL_SIZE[k][0], 0) + (list.length - 1) * 3
  for (const drop of DROP_ORDER) {
    if (width(kinds) <= W - 4) break
    kinds.splice(kinds.lastIndexOf(drop), 1)
  }
  const gap = Math.max(2, Math.floor((W - 4 - width(kinds) + (kinds.length - 1) * 3) / (kinds.length + 1)))
  let wx = gap
  const wall: WallItem[] = kinds.map((kind) => {
    const [w, h, top] = WALL_SIZE[kind]
    const item = { kind, x: wx, y: top, w, h }
    wx += w + gap
    return item
  })
  let y = WALL_LANE + 14

  // One island per room, in columns that fill the width: tables with seats behind and in front, by turns.
  const cols = Math.max(1, Math.floor((W - LEFT - 2) / 100))
  const iw = Math.floor((W - LEFT - 2 - (cols - 1) * 6) / cols)
  const perTable = 2 * Math.max(1, Math.floor((iw - 18) / SEAT_W))
  const islands: Island[] = []
  const tablesOf = (r: Room) => Math.ceil((needs.desks.get(r.id) ?? 0) / perTable)
  // Bots are not rooms: they sit at a station under Automatik.
  const floor = rooms.filter((r) => !r.bot)
  for (let start = 0; start < floor.length; start += cols) {
    const row = floor.slice(start, start + cols)
    const rowH = Math.max(...row.map((r) => HEAD + 2 + (tablesOf(r) ? tablesOf(r) * TABLE_BLOCK : EMPTY_H)))
    const lane = y + rowH + 1
    lanes.push(lane)
    for (let i = 0; i < row.length; i++) {
      const room = row[i]
      const x = LEFT + i * (iw + 6)
      const total = needs.desks.get(room.id) ?? 0
      const cells: DeskCell[] = []
      const tables: Rect[] = []
      for (let j = 0; j < tablesOf(room); j++) {
        const here = Math.min(perTable, total - j * perTable)
        const tw = Math.ceil(here / 2) * SEAT_W + 12
        const tx = x + Math.floor((iw - tw) / 2)
        const top = y + HEAD + j * TABLE_BLOCK
        tables.push({ x: tx, y: top + 9, w: tw, h: 7 })
        for (let s = 0; s < here; s++) {
          const k = j * perTable + s
          const back = s % 2 === 0
          const sx = tx + 3 + Math.floor(s / 2) * SEAT_W + (back ? 0 : 6)
          const sy = back ? top + 1 : top + 12
          // Behind the table you go round its end; in front, straight out.
          const exit = back ? [{ x: tx - 5, y: sy }, { x: tx - 5, y: lane }] : [{ x: sx, y: lane }]
          cells.push({ x: sx, y: sy, roomId: room.id, index: k, seat: { id: `seat:${room.id}:${k}`, x: sx, y: sy, lane, exit } })
        }
      }
      islands.push({ x, y, w: iw, h: rowH, room, cells, tables })
    }
    y = lane + 15
  }

  // Your desk, with a queue to its left for agents waiting for permission.
  const deskX = Math.max(LEFT + 44, Math.floor(W / 2 - 32))
  const deskY = y + 12
  const perRow = Math.max(1, Math.floor((deskX - LEFT - 4) / 10))
  const queue: Spot[] = []
  for (let i = 0; i < Math.max(4, needs.queue); i++) {
    const lane = deskY - 6 + Math.floor(i / perRow) * 14
    if (i % perRow === 0) lanes.push(lane)
    queue.push({ id: `queue:${i}`, x: deskX - 11 - (i % perRow) * 10, y: lane, lane, exit: [] })
  }
  const queueBottom = queue[queue.length - 1].lane + 12
  const host: Spot = { id: 'host', x: deskX + 68, y: deskY - 6, lane: deskY - 6, exit: [] }
  const reception = { x: deskX, y: deskY, w: 64, h: 8, queue, me: { x: deskX + 28, y: deskY - 9 }, host }
  y = Math.max(deskY + 8, queueBottom) + 6

  // The dance floor in front of the booth: the pole at the left, two rows of dancers filled from the
  // middle out, the middle of the front row kept for the guest, and room for speakers at both sides.
  const lw0 = W - LEFT - 2
  const rows = [y + 8, y + 28]
  lanes.push(...rows)
  const poleX = LEFT + 22
  const cx = LEFT + Math.floor(lw0 / 2)
  const guest: Spot = { id: 'guest', x: cx - 4, y: rows[0], lane: rows[0], exit: [] }
  const floorSpots: Spot[] = []
  for (const [r, lane] of rows.entries())
    for (let fx = poleX + 12; fx + 8 <= LEFT + lw0 - 16; fx += 14)
      if (r || Math.abs(fx - guest.x) >= 10) floorSpots.push({ id: '', x: fx, y: lane, lane, exit: [] })
  floorSpots.sort((a, b) => Math.abs(a.x - cx) + (a.lane - rows[0]) / 3 - (Math.abs(b.x - cx) + (b.lane - rows[0]) / 3))
  floorSpots.forEach((s, i) => (s.id = `floor:${i}`))
  const dance = {
    x: LEFT,
    y,
    w: lw0,
    h: DANCE_H,
    speakers: [
      { x: LEFT + 1, y: y + 10, w: 12, h: 26 },
      { x: LEFT + lw0 - 13, y: y + 10, w: 12, h: 26 }
    ],
    ball: { x: cx, y: y - 7 }, // in the gap between the booth and the floor, clear of the dancers
    guest
  }
  facilities.pole = { kind: 'pole', x: poleX, y: y + 3, w: 2, h: DANCE_H - 6, spots: rows.map((lane, i) => ({ id: `pole:${i}`, x: poleX - 7, y: lane, lane, exit: [] })) }
  facilities.floor = { kind: 'floor', x: LEFT, y, w: lw0, h: DANCE_H, spots: floorSpots }
  y += DANCE_H + 4

  // The lounge: sofas for sleepers, a coffee machine, and a corner for ghosts.
  const lw = W - LEFT - 2
  const loungeLane = y + 31
  lanes.push(loungeLane)
  const sofaCount = Math.max(1, Math.min(Math.ceil(Math.max(3, needs.sleepers) / 3), Math.floor((lw - 60) / 42)))
  const sofas: Rect[] = []
  const seats: Spot[] = []
  for (let i = 0; i < sofaCount; i++) {
    const sofa = { x: LEFT + 4 + i * 42, y: y + 13, w: 36, h: 13 }
    sofas.push(sofa)
    for (let j = 0; j < 3; j++) {
      const sxj = sofa.x + 2 + j * 11
      seats.push({ id: `sofa:${i * 3 + j}`, x: sxj, y: sofa.y - 2, lane: loungeLane, exit: [{ x: sxj, y: loungeLane }] })
    }
  }
  const machine = { x: LEFT + lw - 18, y: y + 8, w: 12, h: 18 }
  const coffee = Array.from({ length: Math.max(3, needs.lounge) }, (_, i) => ({
    id: `coffee:${i}`,
    x: machine.x - 11 - i * 9,
    y: loungeLane,
    lane: loungeLane,
    exit: []
  }))
  const ghosts = Array.from({ length: Math.max(3, needs.ghosts) }, (_, i) => {
    const gx = machine.x - 14 - (i % 4) * 11
    return { id: `ghost:${i}`, x: gx, y: y + 6 - Math.floor(i / 4) * 4, lane: loungeLane, exit: [{ x: gx, y: loungeLane }] }
  })
  const lounge = { x: LEFT, y, w: lw, h: 46, sofas, seats, coffee, ghosts, machine, plant: { x: LEFT + lw - 9, y: y + 30, w: 8, h: 14 } }
  const door: Spot = { id: 'door', x: CORRIDOR_X, y: loungeLane, lane: loungeLane, exit: [] }
  y += 50

  // Claude sessions that run outside Orca sit at café tables.
  let outside: Layout['outside'] = null
  if (needs.outside > 0) {
    const perRowOut = Math.max(1, Math.floor((lw - 8) / 28))
    const rowsOut = Math.ceil(needs.outside / perRowOut)
    const tables: Rect[] = []
    const outSeats: Spot[] = []
    for (let i = 0; i < needs.outside; i++) {
      const lane = y + 14 + Math.floor(i / perRowOut) * 20
      if (i % perRowOut === 0) lanes.push(lane)
      const ox = LEFT + 6 + (i % perRowOut) * 28
      outSeats.push({ id: `outside:${i}`, x: ox, y: lane, lane, exit: [] })
      tables.push({ x: ox + 9, y: lane + 6, w: 14, h: 3 })
    }
    outside = { x: LEFT, y, w: lw, h: 16 + rowsOut * 20, tables, seats: outSeats }
    y += outside.h + 4
  }

  // Builds and deploys ride conveyor belts, one per pipeline.
  let pipelines: Layout['pipelines'] = null
  if (needs.pipelines > 0) {
    const belts = Array.from({ length: needs.pipelines }, (_, i) => ({ x: LEFT + 4, y: y + 11 + i * LANE_H, w: lw - 8, h: LANE_H - 1 }))
    pipelines = { x: LEFT, y, w: lw, h: 12 + needs.pipelines * LANE_H, lanes: belts }
    y += pipelines.h + 3
  }

  // Orca bots at their stations, then the other automations as robots with an alarm clock, in rows that wrap.
  let robots: Layout['robots'] = null
  const bots = rooms.filter((r) => r.bot)
  if (bots.length || needs.robots > 0) {
    const items = [...bots.map((r) => ({ room: r, w: STATION_W })), ...Array.from({ length: needs.robots }, () => ({ room: null, w: ROBOT_W }))]
    const rowH = bots.length ? 28 : 20
    const spots: Point[] = []
    const stations: Station[] = []
    let rx = LEFT + 6
    let row = 0
    for (const it of items) {
      if (rx + it.w > LEFT + lw && rx > LEFT + 6) {
        rx = LEFT + 6
        row++
      }
      const top = y + 10 + row * rowH
      if (it.room) {
        const id = it.room.id
        const lane = top + 2
        lanes.push(lane)
        const seats = Array.from({ length: Math.max(1, needs.desks.get(id) ?? 0) }, (_, k) => ({ id: `bot:${id}:${k}`, x: rx + 4 + (k % 3) * 10, y: lane, lane, exit: [] }))
        stations.push({ roomId: id, x: rx, y: top, w: it.w - 4, h: rowH - 2, seats })
      } else spots.push({ x: rx + 2, y: top + 1 })
      rx += it.w
    }
    robots = { x: LEFT, y, w: lw, h: 10 + (row + 1) * rowH, spots, stations }
    y += robots.h + 3
  }

  return {
    W,
    H: y + 2,
    corridorX: CORRIDOR_X,
    lanes: [...new Set(lanes)].sort((a, b) => a - b),
    wall,
    islands,
    facilities,
    reception,
    dance,
    lounge,
    outside,
    pipelines,
    robots,
    door
  }
}

/** The way from where a character is to a spot: out to a lane, along the corridor, and in. */
export function route(from: Point, fromSpot: Spot | null, to: Spot, layout: Layout): Point[] {
  const path: Point[] = []
  let lane: number
  if (fromSpot) {
    path.push(...fromSpot.exit)
    lane = fromSpot.lane
  } else {
    lane = layout.lanes.reduce((best, l) => (Math.abs(l - from.y) < Math.abs(best - from.y) ? l : best), layout.lanes[0])
    path.push({ x: from.x, y: lane })
  }
  if (lane !== to.lane) path.push({ x: layout.corridorX, y: lane }, { x: layout.corridorX, y: to.lane })
  path.push(...[...to.exit].reverse(), { x: to.x, y: to.y })
  return path.filter((p, i) => i === 0 || p.x !== path[i - 1].x || p.y !== path[i - 1].y)
}

/** Where a working agent dances: git push and PRs at the pole, a question for you at your booth, the rest on the floor. */
export function facilityFor(activity: Activity): FacilityKind | null {
  return activity === 'boss' ? null : activity === 'mail' ? 'pole' : 'floor'
}
