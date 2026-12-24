// Hazards: things the stage throws at everyone in the lane. A `sweep` (a
// truck, a trolley) crosses the screen along the lane; a `drop` (a crane's
// crate, a gob of slag) falls on a spot. Each is warned of first, with a mark
// on the ground where it will hit. A level's `hazard` trigger starts a run of
// them, which goes on until the locked fight it belongs to is won, or for
// `count`. Pure TS; the `hazards` sim system owns the live world.

import type { Box } from './combat'
import type { HitReaction } from './moves'
import type { ProjectileShape } from './projectiles'
import type { HazardTrigger } from './level'

/** A plain shape a hazard is drawn with, `at` = [forward, up, depth] from the middle of its underside. */
export interface HazardPart {
  shape: ProjectileShape
  size: [number, number, number]
  at: [number, number, number]
  color: string
  /** Glows in its own colour (headlights, molten metal). */
  glow?: boolean
}

export interface HazardDef {
  /** `sweep` crosses the screen along the lane; `drop` falls on a spot. */
  kind: 'sweep' | 'drop'
  /** The box it hits with: along its way, height, depth. */
  size: [number, number, number]
  /** What it looks like. */
  parts: HazardPart[]
  /** Seconds the ground is marked before it comes. */
  warning: number
  /** Units per second across the screen, or falling. */
  speed: number
  damage: number
  reaction: HitReaction
  /** Sound ids: as the warning starts, as it comes (or lands), and when it hits. */
  warnSound?: string
  sound?: string
  hitSound?: string
}

/** One hazard, warned of or on its way. Mutable. */
export interface Hazard {
  key: number
  def: string
  phase: 'warn' | 'live'
  /** Seconds in this phase. */
  age: number
  x: number
  /** Height of its underside above the floor. */
  y: number
  z: number
  /** Which way a sweep goes. */
  dirX: number
  /** Where a sweep has crossed the screen. */
  endX: number
  /** Everyone and everything it has hit. */
  hit: Set<string>
}

/** A trigger's run of hazards. */
export interface HazardRun {
  trigger: HazardTrigger
  /** Seconds to the next one. */
  timer: number
  sent: number
  /** A locked fight was on while it ran: it ends with that fight. */
  inFight: boolean
}

export interface HazardWorld {
  runs: HazardRun[]
  list: Hazard[]
  nextKey: number
}

export const createHazardWorld = (): HazardWorld => ({ runs: [], list: [], nextKey: 1 })

export const startHazards = (world: HazardWorld, trigger: HazardTrigger): void => {
  world.runs.push({ trigger, timer: trigger.delay ?? 0, sent: 0, inFight: false })
}

export interface HazardStage {
  /** The screen: its middle and half width. */
  cameraX: number
  halfWidth: number
  stageLength: number
  depthBand: [number, number]
  /** A fight holds the screen. */
  locked: boolean
  players: readonly { x: number; z: number }[]
  random: () => number
}

// How far off the screen's edge a sweep starts and ends.
const OFFSCREEN = 1
// A drop starts falling from this high, above the top of the screen.
const DROP_HEIGHT = 9

const place = (world: HazardWorld, def: HazardDef, run: HazardRun, stage: HazardStage): Hazard => {
  const t = run.trigger
  const [z0, z1] = stage.depthBand
  const depth = t.depths?.length ? t.depths[run.sent % t.depths.length] : stage.random()
  const h: Hazard = { key: world.nextKey++, def: t.hazard, phase: 'warn', age: 0, x: 0, y: 0, z: z0 + depth * (z1 - z0), dirX: 1, endX: 0, hit: new Set() }
  if (def.kind === 'sweep') {
    const from = t.from === 'both' ? (run.sent % 2 ? 'left' : 'right') : (t.from ?? 'right')
    const reach = stage.halfWidth + def.size[0] / 2 + OFFSCREEN
    h.dirX = from === 'left' ? 1 : -1
    h.x = stage.cameraX - h.dirX * reach
    h.endX = stage.cameraX + h.dirX * reach
  } else {
    h.y = DROP_HEIGHT
    const target = t.aim === 'players' && stage.players.length ? stage.players[run.sent % stage.players.length] : null
    // Inside the screen, so nobody is hit by something they couldn't see marked.
    const room = Math.max(0, stage.halfWidth - def.size[0])
    h.x = target?.x ?? stage.cameraX + (stage.random() * 2 - 1) * room
    if (target && !t.depths?.length) h.z = target.z
    h.x = Math.min(stage.stageLength, Math.max(0, h.x))
  }
  return h
}

export interface HazardEvents {
  warned: Hazard[]
  /** Sweeps that set off, and drops that hit the ground this step. */
  arrived: Hazard[]
}

/**
 * Advances every run and hazard by `dt`. When the fight a run belongs to is
 * won, the run stops and hazards only warned of are called off; what is
 * already moving plays out. A run with no `count` outside a fight sends one.
 */
export const stepHazards = (world: HazardWorld, defs: Readonly<Record<string, HazardDef>>, stage: HazardStage, dt: number): HazardEvents => {
  const events: HazardEvents = { warned: [], arrived: [] }
  let calledOff = false
  world.runs = world.runs.filter((run) => {
    const def = defs[run.trigger.hazard]
    if (!def) return false
    if (stage.locked) run.inFight = true
    else if (run.inFight) {
      calledOff = true
      return false
    }
    run.timer -= dt
    if (run.timer > 1e-9) return true
    const h = place(world, def, run, stage)
    world.list.push(h)
    events.warned.push(h)
    run.sent++
    run.timer += run.trigger.every
    const count = run.trigger.count ?? (run.inFight ? Infinity : 1)
    return run.sent < count
  })
  if (calledOff) world.list = world.list.filter((h) => h.phase === 'live')

  world.list = world.list.filter((h) => {
    const def = defs[h.def]
    if (!def) return false
    h.age += dt
    if (h.phase === 'warn') {
      if (h.age + 1e-9 < def.warning) return true
      h.phase = 'live'
      h.age = 0
      if (def.kind === 'sweep') events.arrived.push(h)
      return true
    }
    if (def.kind === 'sweep') {
      h.x += h.dirX * def.speed * dt
      return (h.endX - h.x) * h.dirX > 0
    }
    // On the floor for one step, so the landing hits; then it's gone.
    if (h.y <= 0) return false
    h.y = Math.max(0, h.y - def.speed * dt)
    if (h.y === 0) events.arrived.push(h)
    return true
  })
  return events
}

/** The box a live hazard hits with. */
export const hazardBox = (h: Hazard, def: HazardDef, floorTop: number): Box => ({
  center: { x: h.x, y: floorTop + h.y + def.size[1] / 2, z: h.z },
  half: { x: def.size[0] / 2, y: def.size[1] / 2, z: def.size[2] / 2 },
})

/** The ground a hazard is about to hit: the whole way across the screen for a sweep, its spot for a drop. */
export const hazardMark = (h: Hazard, def: HazardDef): { x: number; z: number; width: number; depth: number } =>
  def.kind === 'sweep'
    ? { x: (h.x + h.endX) / 2, z: h.z, width: Math.abs(h.endX - h.x), depth: def.size[2] }
    : { x: h.x, z: h.z, width: def.size[0], depth: def.size[2] }
