// The cast: one character per agent and per subagent, and a guest when the party is big enough. Each
// frame it decides where everyone should be from the World (state, tool, time), walks them there along
// the lanes, and picks their pose: working agents dance, a move per kind of tool.
import type { Agent, Helper, World } from '../protocol.ts'
import { activityOf, type Activity } from '../lib/tools.ts'
import { facilityFor, route, type Layout, type Point, type Spot } from './layout.ts'
import { GUEST_PALETTE, helperPalette, paletteFor, type Palette } from './sprites.ts'

export type Pose =
  | 'stand'
  | 'walk'
  | 'type'
  | 'sit'
  | 'lean'
  | 'wave'
  | 'cheer'
  | 'sleep'
  | 'coffee'
  | 'clipboard'
  | 'ghost'
  // dance moves
  | 'dance'
  | 'hands'
  | 'robot'
  | 'split'
  | 'pole'
  | 'worm'
  | 'moonwalk'
  | 'disco'
  | 'spin'
  | 'clap'
  | 'twirl'

export interface Actor {
  id: string
  kind: 'agent' | 'helper' | 'guest'
  /** The agent's key; for a helper, its parent's key. */
  agentKey: string
  helper: Helper | null
  palette: Palette
  x: number
  y: number
  path: Point[]
  target: Spot | null
  at: Spot | null
  pose: Pose
  wantPose: Pose
  bubble: string | null
  activity: Activity | null
  leaving: 'door' | 'parent' | null
  gone: boolean
  bornAt: number
  vanishAt: number
  cheerUntil: number
  shredUntil: number
  facing: 1 | -1
}

const SPEED = 34
/** The dance move for each kind of tool call. */
const POSE: Record<Activity, Pose> = {
  desk: 'dance',
  bell: 'dance',
  boss: 'clipboard',
  rack: 'hands',
  books: 'robot',
  lab: 'split',
  mail: 'pole',
  archive: 'worm',
  window: 'moonwalk',
  charts: 'disco',
  phone: 'spin',
  board: 'clap',
  easel: 'twirl'
}
/** The guest who joins when the party is big enough, and the moves he goes through. */
export const GUEST = { key: 'guest:remee', name: 'Remee', minParty: 3 } as const

/** How big the party is: agents working plus their running subagents. */
export const partyOf = (agents: readonly Agent[]): number => agents.reduce((n, a) => n + Number(a.state === 'working') + a.helpers.length, 0)
const GUEST_MOVES: Pose[] = ['hands', 'disco', 'dance', 'robot']

export interface CastOptions {
  sleepAfterMs: number
  ghostAfterMs: number
}

export class Cast {
  readonly actors = new Map<string, Actor>()
  /** Desk per agent, stable while it stays in the same room. */
  private readonly desks = new Map<string, { roomId: string; index: number }>()
  private started = false

  /** Puts everyone straight in place on the next sync, e.g. after the panel was resized. */
  snap(): void {
    this.started = false
  }

  /**
   * Desks each room needs: one per agent (hiring is the + on the room's sign). When an agent
   * leaves, only someone sitting beyond the smaller room moves (deskOf).
   */
  deskNeeds(world: World): Map<string, number> {
    const needs = new Map<string, number>(world.rooms.map((r) => [r.id, 0]))
    for (const a of world.agents) if (a.roomId && !a.outside) needs.set(a.roomId, (needs.get(a.roomId) ?? 0) + 1)
    return needs
  }

  isGhost(a: Agent, now: number, o: CastOptions): boolean {
    return !a.outside && (!a.live || ((a.state === 'done' || a.state === 'waiting') && now - a.updatedAt > o.ghostAfterMs))
  }

  sleeping(a: Agent, now: number, o: CastOptions): boolean {
    return a.state === 'done' && now - a.since > o.sleepAfterMs
  }

  private deskOf(a: Agent, layout: Layout): Spot | null {
    const island = layout.islands.find((i) => i.room.id === a.roomId)
    if (!island) return null
    let d = this.desks.get(a.key)
    if (!d || d.roomId !== a.roomId || d.index >= island.cells.length) {
      const used = new Set([...this.desks].filter(([k, v]) => k !== a.key && v.roomId === a.roomId).map(([, v]) => v.index))
      const index = island.cells.findIndex((c) => !used.has(c.index))
      d = { roomId: island.room.id, index: index < 0 ? 0 : index }
      this.desks.set(a.key, d)
    }
    return island.cells[d.index]?.seat ?? null
  }

  /** Where each agent should be, how it should look, and what it says. */
  private plan(world: World, layout: Layout, now: number, o: CastOptions) {
    const plans = new Map<string, { spot: Spot; pose: Pose; bubble: string | null; activity: Activity | null }>()
    const counters = new Map<string, number>()
    const next = (group: string) => {
      const n = counters.get(group) ?? 0
      counters.set(group, n + 1)
      return n
    }
    const pick = (list: Spot[], group: string) => list[next(group) % list.length]
    // Permission prompts get the places nearest your desk; otherwise first come, first served.
    const bySince = [...world.agents].sort((a, b) => Number(b.state === 'blocked') - Number(a.state === 'blocked') || a.since - b.since)
    const coordinators = new Set(world.orchestrations.map((o) => o.coordinatorKey))
    for (const a of bySince) {
      const actor = this.actors.get(a.key)
      const seat = this.deskOf(a, layout) ?? layout.door
      const recent = now - a.since
      const surprised = (a.outcome === 'interruption' || a.outcome === 'cancellation') && recent < 6000 ? '!?' : null
      const station = layout.robots?.stations.find((s) => s.roomId === a.roomId)
      if (station) {
        // A bot stays at its station: it types while it runs and shows a bubble when it needs you.
        const cheering = (actor?.cheerUntil ?? 0) > now
        const bubble = a.state === 'blocked' ? '!' : a.state === 'waiting' ? '?' : cheering ? '✓' : null
        const pose: Pose = a.state === 'working' ? 'type' : cheering ? 'cheer' : a.state === 'blocked' ? 'wave' : 'sit'
        plans.set(a.key, { spot: station.seats[next(`bot:${station.roomId}`) % station.seats.length], pose, bubble, activity: null })
      } else if (a.outside && layout.outside) {
        const asleep = this.sleeping(a, now, o)
        plans.set(a.key, { spot: pick(layout.outside.seats, 'outside'), pose: a.state === 'working' ? 'type' : asleep ? 'sleep' : 'sit', bubble: asleep ? 'z' : null, activity: null })
      } else if (this.isGhost(a, now, o)) {
        plans.set(a.key, { spot: pick(layout.lounge.ghosts, 'ghost'), pose: 'ghost', bubble: null, activity: null })
      } else if (a.state === 'blocked') {
        plans.set(a.key, { spot: pick(layout.reception.queue, 'queue'), pose: 'wave', bubble: '!', activity: null })
      } else if (a.state === 'waiting') {
        plans.set(a.key, { spot: seat, pose: 'lean', bubble: surprised ?? '?', activity: null })
      } else if (a.state === 'working') {
        const activity = activityOf(a.tool, a.toolInput)
        const kind = facilityFor(activity)
        const facility = kind ? layout.facilities[kind] : undefined
        if (activity === 'boss') plans.set(a.key, { spot: pick(layout.reception.queue, 'queue'), pose: 'clipboard', bubble: '?', activity })
        else if (facility) plans.set(a.key, { spot: pick(facility.spots, kind!), pose: POSE[activity], bubble: null, activity })
        else plans.set(a.key, { spot: seat, pose: 'dance', bubble: null, activity })
      } else if ((actor?.cheerUntil ?? 0) > now) {
        plans.set(a.key, { spot: seat, pose: 'cheer', bubble: '✓', activity: null })
      } else if (a.outcome === 'failure' && recent < 20_000) {
        plans.set(a.key, { spot: seat, pose: 'sit', bubble: '…', activity: null })
      } else if (surprised) {
        plans.set(a.key, { spot: seat, pose: 'sit', bubble: surprised, activity: null })
      } else if (a.unseen) {
        // Finished and you have not looked: it waits at your desk with its answer.
        plans.set(a.key, { spot: pick(layout.reception.queue, 'queue'), pose: 'clipboard', bubble: '✓', activity: null })
      } else if (coordinators.has(a.key)) {
        // A coordinator stands beside your booth with its list.
        plans.set(a.key, { spot: layout.reception.host, pose: 'clipboard', bubble: null, activity: null })
      } else if (this.sleeping(a, now, o)) {
        const n = next('sofa')
        const spot = layout.lounge.seats[n] ?? seat
        plans.set(a.key, { spot, pose: 'sleep', bubble: 'z', activity: null })
      } else {
        plans.set(a.key, { spot: pick(layout.lounge.coffee, 'coffee'), pose: 'coffee', bubble: null, activity: null })
      }
    }
    return plans
  }

  private place(actor: Actor, spot: Spot, layout: Layout, instant: boolean): void {
    if (actor.target && actor.target.id === spot.id && actor.target.x === spot.x && actor.target.y === spot.y) return
    if (instant) {
      actor.x = spot.x
      actor.y = spot.y
      actor.path = []
      actor.at = spot
    } else {
      const from = actor.at && actor.target && actor.at.x === actor.x && actor.at.y === actor.y ? actor.at : null
      actor.path = route({ x: actor.x, y: actor.y }, from, spot, layout)
      actor.at = null
    }
    actor.target = spot
  }

  private make(id: string, kind: Actor['kind'], agentKey: string, palette: Palette, at: Point, now: number, helper: Helper | null): Actor {
    return {
      id,
      kind,
      agentKey,
      helper,
      palette,
      x: at.x,
      y: at.y,
      path: [],
      target: null,
      at: null,
      pose: 'stand',
      wantPose: 'stand',
      bubble: null,
      activity: null,
      leaving: null,
      gone: false,
      bornAt: now,
      vanishAt: 0,
      cheerUntil: 0,
      shredUntil: 0,
      facing: 1
    }
  }

  /** Brings the cast in line with the World; the first call puts everyone in place at once. */
  sync(world: World, layout: Layout, now: number, o: CastOptions): void {
    const instant = !this.started
    this.started = true
    const keys = new Set(world.agents.map((a) => a.key))
    // Free the desks of agents that left before planning, so someone who must move can take one.
    for (const key of [...this.desks.keys()]) if (!keys.has(key)) this.desks.delete(key)
    const plans = this.plan(world, layout, now, o)
    // Helpers of an agent that is not dancing take the floor places after the dancing agents.
    const floor = layout.facilities.floor?.spots ?? []
    let floorUsed = [...plans.values()].filter((p) => p.spot.id.startsWith('floor:')).length

    for (const a of world.agents) {
      const plan = plans.get(a.key)!
      let actor = this.actors.get(a.key)
      if (!actor) {
        actor = this.make(a.key, 'agent', a.key, paletteFor(a.sessionId ?? a.key), instant ? plan.spot : layout.door, now, null)
        this.actors.set(a.key, actor)
      }
      actor.leaving = null
      actor.vanishAt = 0
      actor.wantPose = plan.pose
      actor.bubble = plan.bubble
      actor.activity = plan.activity
      this.place(actor, plan.spot, layout, instant)

      a.helpers.forEach((h, i) => {
        const id = `h:${h.id}`
        let helper = this.actors.get(id)
        if (!helper) {
          helper = this.make(id, 'helper', a.key, helperPalette(h.type, h.id), instant ? plan.spot : { x: actor!.x, y: actor!.y }, now, h)
          this.actors.set(id, helper)
        }
        helper.helper = h
        helper.leaving = null
        helper.vanishAt = 0
        // Helpers always dance: only running subagents get here, also while a background workflow leaves their agent idle.
        // They dance beside their agent when it dances, otherwise on the floor.
        // Rows of five; on the left of the agent when the right side has no room for them.
        const dx = 10 + (i % 5) * 7
        const x = plan.spot.x + 50 > layout.W ? plan.spot.x - dx : plan.spot.x + dx
        const beside: Spot = { ...plan.spot, id: `beside:${plan.spot.id}:${i}`, x, y: plan.spot.y + 3 + Math.floor(i / 5) * 5 }
        helper.wantPose = 'dance'
        helper.activity = null
        this.place(helper, plan.activity || !floor.length ? beside : floor[floorUsed++ % floor.length], layout, instant)
      })
    }

    // The guest comes when enough agents and subagents work at once, and leaves when the party calms down.
    const party = partyOf(world.agents)
    let guest = this.actors.get(GUEST.key)
    if (party >= GUEST.minParty) {
      if (!guest) {
        guest = this.make(GUEST.key, 'guest', GUEST.key, GUEST_PALETTE, instant ? layout.dance.guest : layout.door, now, null)
        this.actors.set(GUEST.key, guest)
      }
      guest.leaving = null
      guest.vanishAt = 0
      guest.wantPose = GUEST_MOVES[Math.floor(now / 4000) % GUEST_MOVES.length]
      this.place(guest, layout.dance.guest, layout, instant)
    } else if (guest && !guest.leaving) {
      guest.leaving = 'door'
      this.place(guest, layout.door, layout, false)
    }

    // Agents that left walk out the door; finished helpers walk back to their agent and vanish.
    for (const actor of this.actors.values()) {
      if (actor.kind === 'agent' && !keys.has(actor.id) && !actor.leaving) {
        actor.leaving = 'door'
        actor.bubble = null
        this.place(actor, layout.door, layout, false)
      }
      if (actor.kind === 'helper' && !actor.leaving) {
        const parent = world.agents.find((a) => a.key === actor.agentKey)
        if (!parent || !parent.helpers.some((h) => `h:${h.id}` === actor.id)) {
          actor.leaving = 'parent'
          const home = this.actors.get(actor.agentKey)
          const spot: Spot = home?.target ?? layout.door
          this.place(actor, { ...spot, id: `return:${actor.id}`, x: spot.x + 6, y: spot.y + 3 }, layout, false)
        }
      }
    }
  }

  /** Moves everyone along their paths. */
  step(dt: number, now: number): void {
    for (const actor of this.actors.values()) {
      let budget = SPEED * dt * (actor.kind === 'helper' ? 1.15 : 1)
      while (budget > 0 && actor.path.length) {
        const p = actor.path[0]
        const dx = p.x - actor.x
        const dy = p.y - actor.y
        const dist = Math.hypot(dx, dy)
        if (dx) actor.facing = dx > 0 ? 1 : -1
        if (dist <= budget) {
          actor.x = p.x
          actor.y = p.y
          budget -= dist
          actor.path.shift()
        } else {
          actor.x += (dx / dist) * budget
          actor.y += (dy / dist) * budget
          budget = 0
        }
      }
      if (actor.path.length) {
        actor.pose = actor.kind === 'agent' && actor.wantPose === 'ghost' ? 'ghost' : 'walk'
        continue
      }
      actor.at = actor.target
      actor.pose = actor.wantPose
      if (actor.leaving && !actor.vanishAt) actor.vanishAt = now
      if (actor.leaving && now - actor.vanishAt > 600) actor.gone = true
    }
    for (const [id, actor] of this.actors) if (actor.gone) this.actors.delete(id)
  }

  /** The agent whose desk this is, if any. */
  ownerOf(roomId: string, index: number): string | null {
    for (const [key, d] of this.desks) if (d.roomId === roomId && d.index === index) return key
    return null
  }

  cheer(key: string, now: number): void {
    const actor = this.actors.get(key)
    if (actor) actor.cheerUntil = now + 3500
  }

  shred(key: string, now: number): void {
    const actor = this.actors.get(key)
    if (actor) actor.shredUntil = now + 3500
  }
}
