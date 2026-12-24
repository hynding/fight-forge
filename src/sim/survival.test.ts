import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../config/defaults'
import { createLevelRuntime, stepLevel } from './level'
import { SIM_STEP } from './loop'
import { buildWave, createSurvivalRuntime, stepSurvival, survivalLevel, waveBudget, waveHealth, type SurvivalEvent, type SurvivalSettings } from './survival'

const S = DEFAULT_CONFIG.survival
const cost = (type: string) => S.enemies.find((e) => e.type === type)!.cost
const spent = (n: number, seed = 'a') => buildWave(S, n, seed).enemies.reduce((sum, e) => sum + cost(e.type), 0)
const seeds = ['a', 'b', 'c', 'd', 'e']

describe('buildWave', () => {
  it('is the same for a seed and different between seeds', () => {
    expect(buildWave(S, 7, 'a')).toEqual(buildWave(S, 7, 'a'))
    expect(seeds.map((s) => JSON.stringify(buildWave(S, 7, s)))).not.toEqual(Array(5).fill(JSON.stringify(buildWave(S, 7, 'a'))))
  })
  it('stays in budget, within the most enemies, and only sends types allowed yet', () => {
    for (const seed of seeds)
      for (let n = 1; n <= 60; n++) {
        const wave = buildWave(S, n, seed)
        expect(wave.enemies.length).toBeLessThanOrEqual(S.maxEnemies)
        expect(wave.enemies.length + (wave.boss ? 1 : 0)).toBeGreaterThan(0)
        expect(spent(n, seed)).toBeLessThanOrEqual(waveBudget(S, n) + 1e-9)
        for (const e of wave.enemies) expect(S.enemies.find((x) => x.type === e.type)!.fromWave).toBeLessThanOrEqual(n)
      }
  })
  it('gets tougher, not only bigger', () => {
    const average = (n: number) => {
      const all = seeds.flatMap((s) => buildWave(S, n, s).enemies.map((e) => cost(e.type)))
      return all.reduce((a, b) => a + b, 0) / all.length
    }
    expect(average(18)).toBeGreaterThan(average(6))
    expect(average(6)).toBeGreaterThan(average(1))
    expect(waveHealth(S, 1)).toBe(1)
    expect(waveHealth(S, 26)).toBeGreaterThan(waveHealth(S, 11))
  })
  it('keeps some variety while there is a choice', () => {
    for (const seed of seeds) {
      const types = buildWave(S, 19, seed).enemies.map((e) => e.type)
      for (const t of new Set(types)) expect(types.filter((x) => x === t).length).toBeLessThanOrEqual(Math.ceil(types.length * S.maxShare) + 1)
    }
  })
  it('takes bosses and hazards in turn', () => {
    const { every, types } = S.bosses
    expect([1, 2, 3, 4].map((i) => buildWave(S, every * i, 'a').boss)).toEqual([types[0], types[1], types[2], types[0]])
    expect(buildWave(S, every + 1, 'a').boss).toBeNull()
    expect(buildWave(S, S.hazards.every, 'a').hazard).toEqual(S.hazards.options[0])
    expect(buildWave(S, 1, 'a').hazard).toBeNull()
  })
  it('sends somebody when the budget buys nobody', () => {
    const poor: SurvivalSettings = { ...S, budget: { start: 0.1, perWave: 0 } }
    expect(buildWave(poor, 1, 'a').enemies).toHaveLength(1)
  })
})

describe('stepSurvival', () => {
  /** Plays a run where each enemy lasts `life` seconds. */
  const play = (seconds: number, life = 2) => {
    const level = createLevelRuntime(survivalLevel(S))
    const rt = createSurvivalRuntime(S, 'test')
    const alive = new Map<string, number>()
    const log: (SurvivalEvent & { at: number })[] = []
    let id = 0
    let most = 0
    for (let t = 0; t < seconds; t += SIM_STEP) {
      for (const [k, until] of alive) if (until <= t) alive.delete(k)
      for (const e of stepSurvival(rt, level, S, SIM_STEP)) log.push({ ...e, at: t })
      stepLevel(
        level,
        {
          playerX: 20,
          cameraX: 20,
          isAlive: (k) => alive.has(k),
          spawn: () => {
            alive.set(`e${++id}`, t + life)
            return `e${id}`
          },
        },
        SIM_STEP
      )
      most = Math.max(most, alive.size)
    }
    return { log, most, rt }
  }

  it('goes on wave after wave, with a breather, a reward and points', () => {
    const { log, rt } = play(240)
    expect(rt.wave).toBeGreaterThan(12)
    const starts = log.filter((e) => e.kind === 'start')
    expect(starts.map((e) => e.wave)).toEqual(starts.map((_, i) => i + 1))
    const [first, cleared, second] = log
    expect(first.at).toBeCloseTo(S.breather, 1)
    expect(cleared).toMatchObject({ kind: 'cleared', wave: 1, drops: [], bonus: S.waveBonus })
    expect(second.at - cleared.at).toBeCloseTo(S.breather, 1)
    const tenth = log.find((e) => e.kind === 'cleared' && e.wave === 10)
    expect(tenth).toMatchObject({ drops: ['food', 'feast'], bonus: 10 * S.waveBonus })
  })
  it('never has more than the most alive at once (and a boss)', () => {
    const { most } = play(400, 6)
    expect(most).toBeGreaterThanOrEqual(S.maxAlive)
    expect(most).toBeLessThanOrEqual(S.maxAlive + 1)
  })
})
