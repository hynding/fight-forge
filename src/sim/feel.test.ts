import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../config/defaults'
import { createFeel, feelBossKo, feelKo, feelBusy, feelHit, slowFrame, hitStopFor, rumbleFor, shakeFor, shakeOffset, sparkDirections, stepFeel, type FeelSettings } from './feel'

const S: FeelSettings = DEFAULT_CONFIG.feel
const off: FeelSettings = {
  hitStop: { ...S.hitStop, enabled: false },
  shake: { ...S.shake, enabled: false },
  sparks: { ...S.sparks, enabled: false },
  dust: { ...S.dust, enabled: false },
  damageNumbers: { ...S.damageNumbers, enabled: false },
  rumble: { ...S.rumble, enabled: false },
  ko: { ...S.ko, enabled: false },
  bossKo: { ...S.bossKo, enabled: false },
}
const hit = { at: { x: 1, y: 1, z: 0 }, feet: { x: 1, y: 0, z: 0 }, damage: 10, guarded: false, toPlayer: false, down: false }

describe('rumble', () => {
  const r = S.rumble
  it('scales with damage taken, softer for hits dealt, and only involving the player', () => {
    expect(rumbleFor(S, { damage: 10, toPlayer: true, byPlayer: false, ko: false })).toBeCloseTo(r.base + 10 * r.perDamage)
    expect(rumbleFor(S, { damage: 10, toPlayer: false, byPlayer: true, ko: false })).toBeCloseTo((r.base + 10 * r.perDamage) * r.dealt)
    expect(rumbleFor(S, { damage: 10, toPlayer: false, byPlayer: false, ko: true })).toBe(0)
    expect(rumbleFor(S, { damage: 1e4, toPlayer: true, byPlayer: false, ko: false })).toBe(r.max)
  })
  it('kicks harder on a KO, and not at all when off', () => {
    expect(rumbleFor(S, { damage: 1, toPlayer: false, byPlayer: true, ko: true })).toBe(r.ko)
    expect(rumbleFor(off, { damage: 10, toPlayer: true, byPlayer: false, ko: true })).toBe(0)
  })
})

describe('game feel', () => {
  it('scales hit-stop and shake with damage, up to a cap, or not at all when off', () => {
    expect(hitStopFor(10, S)).toBeCloseTo(S.hitStop.base + 10 * S.hitStop.perDamage)
    expect(hitStopFor(10_000, S)).toBe(S.hitStop.max)
    expect(shakeFor(10_000, S)).toBe(S.shake.max)
    expect(hitStopFor(10, off)).toBe(0)
    expect(shakeFor(10, off)).toBe(0)
  })

  it('adds sparks and a damage number per hit, dust only when knocked down', () => {
    const f = createFeel()
    feelHit(f, S, hit)
    expect(f.effects.map((e) => e.kind)).toEqual(['sparks', 'number'])
    feelHit(f, S, { ...hit, guarded: true, toPlayer: true, down: true, damage: 3 })
    const [sparks, dust, num] = f.effects.slice(2)
    expect(sparks).toMatchObject({ kind: 'sparks', color: S.sparks.blockColor })
    expect(dust).toMatchObject({ kind: 'dust', x: 1, y: 0 })
    expect(num).toMatchObject({ kind: 'number', text: '3', color: S.damageNumbers.playerColor })
    expect(new Set(f.effects.map((e) => e.id)).size).toBe(5)
  })

  it('keeps the strongest hold and shake, and lets them die away', () => {
    const f = createFeel()
    feelHit(f, S, { ...hit, damage: 30 })
    const big = f.hold
    feelHit(f, S, { ...hit, damage: 1 })
    expect(f.hold).toBe(big)
    const shake = f.shake
    stepFeel(f, S, 0.1)
    expect(f.shake).toBeLessThan(shake)
    stepFeel(f, S, 5)
    expect(f.shake).toBe(0)
    expect(f.effects).toEqual([])
  })

  it('does nothing visible with every effect off', () => {
    const f = createFeel()
    feelHit(f, off, { ...hit, down: true })
    expect(f).toMatchObject({ hold: 0, shake: 0, effects: [] })
  })

  it('wobbles within the amplitude and spreads sparks all round', () => {
    for (let t = 0; t < 1; t += 0.013) {
      const o = shakeOffset(0.2, t)
      expect(Math.abs(o.x)).toBeLessThanOrEqual(0.2 + 1e-9)
      expect(Math.abs(o.y)).toBeLessThanOrEqual(0.2 + 1e-9)
    }
    const d = sparkDirections(6, 3)
    expect(d).toHaveLength(6)
    expect(d.some((v) => v.x > 0) && d.some((v) => v.x < 0) && d.some((v) => v.y > 0) && d.some((v) => v.y < 0)).toBe(true)
  })
})

describe('boss KO', () => {
  it('holds, shakes, then plays at the slow-motion speed for its duration', () => {
    const f = createFeel()
    feelBossKo(f, S)
    expect(f.hold).toBe(S.bossKo.hitStop)
    expect(f.shake).toBe(S.bossKo.shake)
    expect(feelBusy(f)).toBe(true)
    f.hold = 0
    const frames = Math.round(S.bossKo.duration * 60)
    let advanced = 0
    for (let i = 0; i < frames; i++) if (slowFrame(f, 1 / 60)) advanced++
    expect(advanced).toBeCloseTo(frames * S.bossKo.slowMotion, -1)
    expect(feelBusy(f)).toBe(false)
    expect(slowFrame(f, 1 / 60)).toBe(true)
  })

  it('does nothing when turned off', () => {
    const f = createFeel()
    feelBossKo(f, off)
    expect(feelBusy(f)).toBe(false)
  })
})

describe('knockout feel', () => {
  const launch = { id: 'e', type: 'BASIC', color: '#00ff00', at: { x: 1, y: 1, z: 0 }, dirX: 1, knockback: { x: 0, y: 0 }, facing: -1, floorY: 1 }
  it('holds, shakes and sends the body flying', () => {
    const f = createFeel()
    feelKo(f, S, launch)
    expect(f.hold).toBe(S.ko.hitStop)
    expect(f.shake).toBe(S.ko.shake)
    expect(f.fallen).toHaveLength(1)
  })
  it('does nothing when off', () => {
    const f = createFeel()
    feelKo(f, off, launch)
    expect(f).toEqual(createFeel())
  })
})
