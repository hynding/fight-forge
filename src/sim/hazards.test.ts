import { describe, expect, it } from 'vitest'
import { createHazardWorld, hazardBox, hazardMark, startHazards, stepHazards, type HazardDef, type HazardStage } from './hazards'
import type { HazardTrigger } from './level'

const reaction = { hitstun: 0, knockback: { x: 5, y: 5 }, knockdown: true }
const defs: Record<string, HazardDef> = {
  truck: { kind: 'sweep', size: [4, 2, 1.6], parts: [], warning: 1, speed: 20, damage: 18, reaction },
  crate: { kind: 'drop', size: [1.5, 1.5, 1.5], parts: [], warning: 1, speed: 18, damage: 15, reaction },
}
const stage = (over: Partial<HazardStage> = {}): HazardStage => ({
  cameraX: 50,
  halfWidth: 8,
  stageLength: 100,
  depthBand: [-3, 3],
  locked: true,
  players: [{ x: 48, z: 1 }],
  random: () => 0.5,
  ...over,
})
const trigger = (over: Partial<HazardTrigger> = {}): HazardTrigger => ({ kind: 'hazard', at: 0, hazard: 'truck', every: 4, ...over })
const DT = 1 / 60
const run = (w: ReturnType<typeof createHazardWorld>, seconds: number, s = stage()) => {
  let warned = 0
  let arrived = 0
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    const e = stepHazards(w, defs, s, DT)
    warned += e.warned.length
    arrived += e.arrived.length
  }
  return { warned, arrived }
}

describe('hazards', () => {
  it('marks the lane, then sweeps across the whole screen and is gone', () => {
    const w = createHazardWorld()
    startHazards(w, trigger({ depths: [1], count: 1 }))
    run(w, 0.5)
    const h = w.list[0]
    expect(h.phase).toBe('warn')
    expect(h.dirX).toBe(-1)
    expect(h.z).toBe(3)
    const mark = hazardMark(h, defs.truck)
    expect(mark.x).toBeCloseTo(50)
    expect(mark.width).toBeGreaterThan(16)
    const x = h.x
    run(w, 1)
    expect(h.phase).toBe('live')
    expect(h.x).toBeLessThan(x)
    run(w, 1.5)
    expect(w.list).toEqual([])
    expect(w.runs).toEqual([])
  })

  it('takes turns between the sides and through the depths', () => {
    const w = createHazardWorld()
    startHazards(w, trigger({ from: 'both', depths: [0, 1], every: 0.1, count: 3 }))
    run(w, 0.5)
    expect(w.list.map((h) => [h.dirX, h.z])).toEqual([[-1, -3], [1, 3], [-1, -3]])
  })

  it('drops on the spot a player had when it was marked', () => {
    const w = createHazardWorld()
    startHazards(w, trigger({ hazard: 'crate', aim: 'players', count: 1 }))
    run(w, 0.5)
    run(w, 0.4, stage({ players: [{ x: 45, z: -2 }] }))
    const h = w.list[0]
    expect([h.x, h.z]).toEqual([48, 1])
    expect(hazardBox(h, defs.crate, 0).center.y).toBeGreaterThan(8)
    let landed = null
    for (let i = 0; i < 60 && !landed; i++) if (stepHazards(w, defs, stage(), DT).arrived.length) landed = hazardBox(h, defs.crate, 0)
    expect(landed?.center.y).toBe(0.75)
    run(w, 0.1)
    expect(w.list).toEqual([])
  })

  it('goes on until its fight is won, then calls off what was only warned of', () => {
    const w = createHazardWorld()
    startHazards(w, trigger({ every: 2, delay: 1 }))
    expect(run(w, 9.5).warned).toBe(5)
    expect(w.list.some((h) => h.phase === 'warn')).toBe(true)
    run(w, 0.1, stage({ locked: false }))
    expect(w.runs).toEqual([])
    expect(w.list.every((h) => h.phase === 'live')).toBe(true)
    expect(run(w, 5, stage({ locked: false })).warned).toBe(0)
    expect(w.list).toEqual([])
  })

  it('sends just one outside a fight, unless told how many', () => {
    const w = createHazardWorld()
    startHazards(w, trigger())
    startHazards(w, trigger({ count: 3, every: 1 }))
    expect(run(w, 10, stage({ locked: false })).warned).toBe(4)
  })
})
