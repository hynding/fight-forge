// Walking around solid props. Enemies head straight for their spot; when a
// prop is in the way they go round the nearer end of it instead of pushing
// against it, and they don't attack through one. Boxes on the floor plan
// (X along the stage, Z across the lane). Pure TS.

import type { Vec2 } from './fighter'

/** A solid prop's footprint. */
export interface Obstacle {
  x: number
  z: number
  halfX: number
  halfZ: number
}

export interface Avoidance {
  obstacles: readonly Obstacle[]
  /** Half the walker's width: how far its centre keeps from a prop. */
  radius: number
  /** The lane it can walk in. */
  minZ: number
  maxZ: number
}

// Corners are walked round this much wider than needed, so the walker clears them.
const CLEARANCE = 0.12

const inside = (p: Vec2, o: Obstacle, grow: number): boolean =>
  Math.abs(p.x - o.x) < o.halfX + grow && Math.abs(p.z - o.z) < o.halfZ + grow

/** Whether the straight line `a` to `b` passes through `o`, grown by `grow`. */
export const crosses = (a: Vec2, b: Vec2, o: Obstacle, grow: number): boolean => {
  let t0 = 0
  let t1 = 1
  for (const [p, d, c, h] of [
    [a.x, b.x - a.x, o.x, o.halfX + grow],
    [a.z, b.z - a.z, o.z, o.halfZ + grow],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(p - c) >= h) return false
      continue
    }
    const u = (c - h - p) / d
    const v = (c + h - p) / d
    t0 = Math.max(t0, Math.min(u, v))
    t1 = Math.min(t1, Math.max(u, v))
  }
  return t0 < t1
}

/** A prop stands between two fighters. One that either of them stands on doesn't count. */
export const blockedBetween = (a: Vec2, b: Vec2, obstacles: readonly Obstacle[]): boolean =>
  obstacles.some((o) => !inside(a, o, 0) && !inside(b, o, 0) && crosses(a, b, o, 0))

/** Whether a spot to attack `target` from is no good: a prop is in between, or there's no room to stand there beside one. */
export const spotBlocked = (spot: Vec2, target: Vec2, { obstacles, radius }: Avoidance): boolean =>
  blockedBetween(spot, target, obstacles) || obstacles.some((o) => inside(spot, o, radius) && !inside(target, o, 0))

/**
 * Where to walk next to get from `self` to `goal`: `goal` itself when the way
 * is clear, else the corner of the first prop in the way that makes the
 * shortest trip round it inside the lane. A goal inside a prop (the target
 * stands on it) becomes the nearest free point beside it.
 */
export const steerRound = (self: Vec2, goal: Vec2, { obstacles, radius, minZ, maxZ }: Avoidance): Vec2 => {
  let to = goal
  for (const o of obstacles) {
    if (!inside(to, o, radius)) continue
    const side = self.x >= o.x ? 1 : -1
    to = { x: o.x + side * (o.halfX + radius + CLEARANCE), z: to.z }
  }
  // The first one met, measured from the walker.
  const inWay = obstacles
    .filter((o) => crosses(self, to, o, radius))
    .sort((a, b) => Math.hypot(a.x - self.x, a.z - self.z) - Math.hypot(b.x - self.x, b.z - self.z))[0]
  if (!inWay) return to

  const dx = inWay.halfX + radius + CLEARANCE
  const dz = inWay.halfZ + radius + CLEARANCE
  let best: { at: Vec2; trip: number } | null = null
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const at = { x: inWay.x + sx * dx, z: inWay.z + sz * dz }
      if (at.z < minZ || at.z > maxZ) continue
      // A corner round the far side of the prop isn't reachable in a straight line.
      if (crosses(self, at, inWay, radius * 0.9)) continue
      // Standing on it already: it's the other corner of this side that gets round.
      const here = Math.hypot(at.x - self.x, at.z - self.z)
      if (here < CLEARANCE) continue
      const onward = Math.hypot(to.x - at.x, to.z - at.z) + (crosses(at, to, inWay, radius * 0.9) ? 2 * Math.min(dx, dz) : 0)
      if (!best || here + onward < best.trip) best = { at, trip: here + onward }
    }
  return best?.at ?? to
}
