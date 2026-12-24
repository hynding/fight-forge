import { describe, expect, it } from 'vitest'
import { blockedBetween, crosses, steerRound, type Obstacle, spotBlocked } from './avoid'

const platform: Obstacle = { x: 10, z: -2.4, halfX: 1.5, halfZ: 0.75 }
const crate: Obstacle = { x: 10, z: 0, halfX: 0.5, halfZ: 0.5 }
const lane = { radius: 0.25, minZ: -3, maxZ: 3 }

/** Walks at 3 units a second, pushed back out of any prop, as the physics does. */
const walk = (from: { x: number; z: number }, goal: { x: number; z: number }, obstacles: Obstacle[], seconds = 8) => {
  const p = { ...from }
  for (let i = 0; i < seconds * 60; i++) {
    const to = steerRound(p, goal, { ...lane, obstacles })
    const d = Math.hypot(to.x - p.x, to.z - p.z)
    if (d < 0.05) break
    const next = { x: p.x + ((to.x - p.x) / d) * 0.05, z: p.z + ((to.z - p.z) / d) * 0.05 }
    const free = (q: { x: number; z: number }) =>
      obstacles.every((o) => Math.abs(q.x - o.x) >= o.halfX + 0.25 || Math.abs(q.z - o.z) >= o.halfZ + 0.25)
    if (free({ x: next.x, z: p.z })) p.x = next.x
    if (free({ x: p.x, z: next.z })) p.z = next.z
  }
  return Math.hypot(goal.x - p.x, goal.z - p.z)
}

describe('crosses', () => {
  it('sees a line through a box, and not one beside or short of it', () => {
    expect(crosses({ x: 5, z: 0 }, { x: 15, z: 0 }, crate, 0)).toBe(true)
    expect(crosses({ x: 5, z: 0 }, { x: 9, z: 0 }, crate, 0)).toBe(false)
    expect(crosses({ x: 5, z: 1 }, { x: 15, z: 1 }, crate, 0)).toBe(false)
    expect(crosses({ x: 5, z: 0.6 }, { x: 15, z: 0.6 }, crate, 0.25)).toBe(true)
  })
})

describe('blockedBetween', () => {
  it('blocks across a prop, but not for someone standing on it', () => {
    expect(blockedBetween({ x: 9, z: 0 }, { x: 11, z: 0 }, [crate])).toBe(true)
    expect(blockedBetween({ x: 9, z: 0 }, { x: 10, z: 0 }, [crate])).toBe(false)
    expect(blockedBetween({ x: 9, z: 2 }, { x: 11, z: 2 }, [crate])).toBe(false)
  })
})

describe('steerRound', () => {
  it('goes straight when the way is clear', () => {
    expect(steerRound({ x: 5, z: 2 }, { x: 15, z: 2 }, { ...lane, obstacles: [crate] })).toEqual({ x: 15, z: 2 })
  })

  it('gets round a crate from either side, and round a platform against the back wall', () => {
    expect(walk({ x: 5, z: 0 }, { x: 15, z: 0.1 }, [crate])).toBeLessThan(0.1)
    expect(walk({ x: 15, z: -0.2 }, { x: 5, z: 0 }, [crate])).toBeLessThan(0.1)
    expect(walk({ x: 6, z: -2.5 }, { x: 14, z: -2.5 }, [platform])).toBeLessThan(0.1)
    expect(walk({ x: 14, z: -2.9 }, { x: 6, z: -2.9 }, [platform])).toBeLessThan(0.1)
  })

  it('gets round a row of props one after another', () => {
    const row = [crate, { ...crate, x: 13, z: 0.6 }, { ...crate, x: 16, z: -0.4 }]
    expect(walk({ x: 5, z: 0 }, { x: 20, z: 0 }, row, 12)).toBeLessThan(0.1)
  })

  it('walks to the edge of a prop its goal is inside', () => {
    const to = steerRound({ x: 5, z: -2.4 }, { x: 10, z: -2.4 }, { ...lane, obstacles: [platform] })
    expect(to.x).toBeLessThan(8.3)
    expect(to.z).toBe(-2.4)
  })
})

describe('spotBlocked', () => {
  const avoid = { obstacles: [{ x: 0, z: 0, halfX: 0.75, halfZ: 0.75 }], radius: 0.4, minZ: -3, maxZ: 3 }
  it('needs room to stand, and nothing in between', () => {
    const target = { x: 1.6, z: 0 }
    // Inside the prop, and too close beside it.
    expect(spotBlocked({ x: 0.4, z: 0 }, target, avoid)).toBe(true)
    expect(spotBlocked({ x: 1, z: 0 }, target, avoid)).toBe(true)
    expect(spotBlocked({ x: -2, z: 0 }, target, avoid)).toBe(true)
    expect(spotBlocked({ x: 2.8, z: 0 }, target, avoid)).toBe(false)
  })
  it('lets it climb after a target standing on the prop', () => {
    expect(spotBlocked({ x: 0.5, z: 0 }, { x: 0, z: 0 }, avoid)).toBe(false)
  })
})
