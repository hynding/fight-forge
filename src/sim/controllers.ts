// Controllers turn a source of decisions (keyboard, AI) into a fighter Intent.

import type { Controls } from './actions'
import type { Intent, Vec2 } from './fighter'
import { blockedBetween, steerRound, type Avoidance } from './avoid'

/** Keyboard (or later gamepad) to Intent. Opposite keys: forward and left win, as before. */
export const inputIntent = (c: Controls): Intent => ({
  move: {
    x: c.left ? -1 : c.right ? 1 : 0,
    z: c.forward ? -1 : c.backward ? 1 : 0,
  },
  jump: c.jump,
  attack: c.attack,
  block: c.block,
  dodge: c.dodge,
})

/** Shared enemy AI tuning (the content's `enemy` settings, aggro scaled per type). */
export interface BrawlerConfig {
  aggroRange: number
  /** An enemy attacks only when this close to the player in depth (Z), lined up like a beat 'em up. */
  depthTolerance: number
  minSpacing: number
  crowdedThreshold: number
  avoidanceWeight: number
  circleSpeedFactor: number
  patrol: {
    retargetInterval: number
    minDistance: number
    maxDistance: number
    speedFactor: number
    arriveDistance: number
  }
}

/**
 * One archetype's strategy, as data. `approach` picks where the enemy stands:
 * `beside` the target on the side it's already on, or `behind` the target
 * (detouring around it in depth). `reach` is how close in X it must be to
 * attack, `standOff` the fraction of reach it stands at, and `attackFrom`
 * whether it attacks from any side or only from behind.
 */
export interface AiBehavior {
  approach: 'beside' | 'behind'
  reach: number
  standOff: number
  attackFrom: 'any' | 'behind'
  /** How far in X a `far` attack (a charge) can start from; without it the type only attacks within `reach`. */
  farReach?: number
}

/** What the AI can see this step. Positions are planar (X/Z). */
export interface BrawlerContext {
  self: Vec2
  target: Vec2
  /** Which way the target faces (±1); flankers go behind it. */
  targetFacingX?: number
  /** Other enemies, for spacing. */
  others: Iterable<Vec2>
  /** True when every attack token is held by other enemies. */
  tokensTaken: boolean
  /** Engage regardless of distance (e.g. the enemy is off screen, walking in or left behind). */
  forceEngage?: boolean
  /** A `far` attack is ready: the enemy may attack from `farReach` instead of walking in. */
  farAttack?: boolean
  /** The solid props to walk round (and not attack through). */
  avoid?: Avoidance
  /** The X range the players can stand in: enemies fight from there, not from out of sight or reach. */
  screen?: { minX: number; maxX: number }
}

/** Per-enemy AI memory, kept between steps. */
export interface BrawlerMemory {
  patrolTarget: Vec2 | null
  patrolTimer: number
  /** Once engaged, an enemy keeps coming at the target instead of drifting back to patrol. */
  engaged: boolean
}

export const createBrawlerMemory = (): BrawlerMemory => ({
  patrolTarget: null,
  patrolTimer: 0,
  engaged: false,
})

const len = (v: Vec2) => Math.hypot(v.x, v.z)
const normalize = (v: Vec2): Vec2 => {
  const l = len(v)
  return l > 0 ? { x: v.x / l, z: v.z / l } : { x: 0, z: 0 }
}
const scale = (v: Vec2, s: number): Vec2 => ({ x: v.x * s, z: v.z * s })

/** Push away from neighbours closer than `minSpacing`, stronger when closer. */
export const spacingPush = (self: Vec2, others: Iterable<Vec2>, minSpacing: number): Vec2 => {
  const push = { x: 0, z: 0 }
  for (const o of others) {
    const away = { x: self.x - o.x, z: self.z - o.z }
    const d = len(away)
    if (d < minSpacing && d > 0) {
      const n = scale(away, 1 / d)
      const w = (minSpacing - d) / minSpacing
      push.x += n.x * w
      push.z += n.z * w
    }
  }
  return push
}

// Another enemy this close to a spot (and closer than us) has it.
const SPOT_TAKEN = 1.5

// Closer than this to its approach spot, an enemy stops walking.
const SPOT_ARRIVED = 0.15

// How far past where the players can stand an enemy may fight from: beside a
// player at the very edge, still in reach of a jab.
const PAST_EDGE = 1

// How far a flanker swings out in depth to get around the target.
const FLANK_DETOUR = 1.6

/**
 * Where the enemy wants to stand to attack, by its approach strategy. One
 * that waits outside its reach (a thrower) stays where the players can get
 * at it: on the screen, even if that is closer than it would like.
 */
export const approachSpot = (ctx: BrawlerContext, behavior: AiBehavior): Vec2 => {
  const spot = freeSpot(ctx, behavior)
  if (!ctx.screen || behavior.standOff <= 1) return spot
  return { x: Math.min(ctx.screen.maxX, Math.max(ctx.screen.minX, spot.x)), z: spot.z }
}

const freeSpot = (ctx: BrawlerContext, behavior: AiBehavior): Vec2 => {
  const distance = behavior.reach * behavior.standOff
  const sideNow = ctx.self.x >= ctx.target.x ? 1 : -1
  if (behavior.approach === 'beside') {
    const mine = { x: ctx.target.x + sideNow * distance, z: ctx.target.z }
    const other = { x: ctx.target.x - sideNow * distance, z: ctx.target.z }
    // A prop between this side's spot and the target: attack from the other side.
    const props = ctx.avoid?.obstacles ?? []
    if (blockedBetween(mine, ctx.target, props) && !blockedBetween(other, ctx.target, props)) return other
    // Someone closer already has this side's spot: take the other side, so
    // two enemies don't push each other off the line forever.
    const myDist = Math.hypot(mine.x - ctx.self.x, mine.z - ctx.self.z)
    for (const o of ctx.others) {
      const d = Math.hypot(mine.x - o.x, mine.z - o.z)
      if (d < myDist && d < SPOT_TAKEN && !blockedBetween(other, ctx.target, props)) return other
    }
    return mine
  }
  // Behind: the side the target faces away from.
  const back = -(ctx.targetFacingX ?? 1)
  const spot = { x: ctx.target.x + back * distance, z: ctx.target.z }
  // On the wrong side and close: swing out in depth to get around it.
  if (sideNow !== back && Math.abs(ctx.self.x - ctx.target.x) < behavior.reach * 2) {
    spot.z += (ctx.self.z <= ctx.target.z ? -1 : 1) * FLANK_DETOUR
  }
  return spot
}

/** Lined up to attack: within reach in X, depth tolerance in Z, on an allowed side, and with no prop in between. */
export const inAttackPosition = (
  ctx: BrawlerContext,
  cfg: BrawlerConfig,
  behavior: AiBehavior
): boolean => {
  const dx = ctx.target.x - ctx.self.x
  const dz = ctx.target.z - ctx.self.z
  if (Math.abs(dx) > behavior.reach || Math.abs(dz) > cfg.depthTolerance) return false
  if (ctx.avoid && blockedBetween(ctx.self, ctx.target, ctx.avoid.obstacles)) return false
  if (behavior.attackFrom === 'any') return true
  const side = ctx.self.x >= ctx.target.x ? 1 : -1
  return side === -(ctx.targetFacingX ?? 1)
}

/**
 * Outside reach but within `farReach` in X (and lined up in depth, on an
 * allowed side): where a `far` attack such as a charge can start.
 */
export const inFarPosition = (ctx: BrawlerContext, cfg: BrawlerConfig, behavior: AiBehavior): boolean => {
  if (behavior.farReach === undefined) return false
  const dx = Math.abs(ctx.target.x - ctx.self.x)
  if (dx <= behavior.reach || dx > behavior.farReach) return false
  return inAttackPosition(ctx, cfg, { ...behavior, reach: behavior.farReach })
}

/** Which kind of attack fits where the enemy stands now, if any. */
export const attackRangeAt = (ctx: BrawlerContext, cfg: BrawlerConfig, behavior: AiBehavior): 'near' | 'far' | null =>
  inAttackPosition(ctx, cfg, behavior) ? 'near' : inFarPosition(ctx, cfg, behavior) ? 'far' : null

/**
 * Enemy AI shared by every archetype: once engaged, walk to the behavior's
 * approach spot (level with the target in depth), round any prop in the way
 * (`ctx.avoid`), keeping spacing from other enemies. In attack position, circle if crowded while someone else is
 * attacking, otherwise stand and ask to attack (the attack token). Until it
 * first comes within aggro range (or is forced to engage, as off-screen
 * enemies are), patrol to random nearby points; after that it stays engaged.
 * With a `far` attack ready (`ctx.farAttack`) it also attacks from far reach.
 * Always faces the target horizontally.
 *
 * `move` is the walk-speed fraction, so patrol and circling are slower.
 */
export const enemyIntent = (
  ctx: BrawlerContext,
  mem: BrawlerMemory,
  cfg: BrawlerConfig,
  behavior: AiBehavior,
  dt: number,
  random: () => number = Math.random
): Intent => {
  const toTarget = { x: ctx.target.x - ctx.self.x, z: ctx.target.z - ctx.self.z }
  const distance = len(toTarget)

  if (ctx.forceEngage || distance < cfg.aggroRange) mem.engaged = true

  if (mem.engaged) {
    const dir = normalize(toTarget)
    const face = { x: toTarget.x, z: 0 }
    const push = spacingPush(ctx.self, ctx.others, cfg.minSpacing)
    const crowded = len(push) > cfg.crowdedThreshold

    // Out past where the players can go: come in before fighting.
    if (ctx.screen) {
      const { minX, maxX } = ctx.screen
      const inX = Math.min(maxX, Math.max(minX, ctx.self.x))
      if (Math.abs(ctx.self.x - inX) > PAST_EDGE) {
        const goal = { x: inX, z: ctx.target.z }
        const to = ctx.avoid ? steerRound(ctx.self, goal, ctx.avoid) : goal
        return { move: normalize({ x: to.x - ctx.self.x, z: to.z - ctx.self.z }), face, jump: false, attack: false }
      }
    }

    // A charge from far reach, when one is ready.
    if (ctx.farAttack && !ctx.tokensTaken && inFarPosition(ctx, cfg, behavior)) {
      return { move: { x: 0, z: 0 }, face, jump: false, attack: true }
    }

    if (!inAttackPosition(ctx, cfg, behavior)) {
      const spot = approachSpot(ctx, behavior)
      const toSpot = { x: spot.x - ctx.self.x, z: spot.z - ctx.self.z }
      // At a spot outside reach (a thrower keeping its distance): wait there.
      if (len(toSpot) < SPOT_ARRIVED && !crowded) return { move: { x: 0, z: 0 }, face, jump: false, attack: false }
      const next = ctx.avoid ? steerRound(ctx.self, spot, ctx.avoid) : spot
      let move = normalize({ x: next.x - ctx.self.x, z: next.z - ctx.self.z })
      if (crowded) {
        const p = scale(normalize(push), cfg.avoidanceWeight)
        const d = scale(move, 1 - cfg.avoidanceWeight)
        move = normalize({ x: p.x + d.x, z: p.z + d.z })
      }
      return { move, face, jump: false, attack: false }
    }

    if (crowded && ctx.tokensTaken) {
      // Circle sideways (perpendicular to the target direction) while waiting.
      const circle = scale({ x: -dir.z, z: dir.x }, cfg.circleSpeedFactor)
      return { move: circle, face, jump: false, attack: false }
    }

    return { move: { x: 0, z: 0 }, face, jump: false, attack: true }
  }

  // Patrol
  mem.patrolTimer += dt
  if (!mem.patrolTarget || mem.patrolTimer > cfg.patrol.retargetInterval) {
    const angle = random() * Math.PI * 2
    const d =
      cfg.patrol.minDistance + random() * (cfg.patrol.maxDistance - cfg.patrol.minDistance)
    mem.patrolTarget = { x: ctx.self.x + Math.cos(angle) * d, z: ctx.self.z + Math.sin(angle) * d }
    mem.patrolTimer = 0
  }

  const patrolTo = ctx.avoid ? steerRound(ctx.self, mem.patrolTarget, ctx.avoid) : mem.patrolTarget
  const toPatrol = { x: patrolTo.x - ctx.self.x, z: patrolTo.z - ctx.self.z }
  if (len(toPatrol) > cfg.patrol.arriveDistance) {
    const dir = normalize(toPatrol)
    return { move: scale(dir, cfg.patrol.speedFactor), face: dir, jump: false, attack: false }
  }
  return { move: { x: 0, z: 0 }, jump: false, attack: false }
}
