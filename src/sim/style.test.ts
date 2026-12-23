import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../config/defaults'
import { LEVELS } from '../config/levels'
import { NO_COMBO, NO_STATS, addHit, comboBonus, gradeLevel, parTime, statsWithHit, type LevelStats } from './style'

const S = DEFAULT_CONFIG.scoring
const combo = (...moves: string[]) => moves.reduce(addHit, NO_COMBO)

describe('combos', () => {
  it('pays nothing under the minimum', () => {
    expect(comboBonus(combo('jab', 'jab2'), S.combo)).toBe(0)
  })
  it('pays more for variety than for repeating one move', () => {
    const same = comboBonus(combo('jab', 'jab', 'jab', 'jab', 'jab', 'jab'), S.combo)
    const varied = comboBonus(combo('jab', 'jab2', 'hook', 'uppercut'), S.combo)
    expect(same).toBe(6 * S.combo.perHit)
    expect(varied).toBe(4 * S.combo.perHit + 3 * S.combo.perMove)
    expect(varied).toBeGreaterThan(same)
  })
  it('tracks the best combo and the moves that landed', () => {
    let s: LevelStats = NO_STATS
    let c = NO_COMBO
    for (const m of ['jab', 'jab2', 'jab']) {
      c = addHit(c, m)
      s = statsWithHit(s, c, m)
    }
    s = statsWithHit(s, addHit(NO_COMBO, 'haymaker'), 'haymaker')
    expect(s).toEqual({ damageTaken: 0, bestCombo: 3, moves: ['jab', 'jab2', 'haymaker'] })
  })
})

describe('grades', () => {
  const moves = Array.from({ length: S.grade.targetMoves }, (_, i) => `m${i}`)
  const player = (damageTaken: number, bestCombo: number, used = moves) => ({ stats: { damageTaken, bestCombo, moves: used }, maxHealth: 100 })

  it('gives an S for a clean, varied, quick level', () => {
    expect(gradeLevel([player(0, S.grade.targetCombo)], 60, 60, S.grade)).toMatchObject({ grade: 'S', points: 100 })
  })
  it('gives a D for a slow, battered, one-move level', () => {
    expect(gradeLevel([player(300, 2, ['jab'])], 200, 60, S.grade).grade).toBe('D')
  })
  it('gets worse with damage and with time', () => {
    const at = (damage: number, time: number) => gradeLevel([player(damage, 5)], time, 60, S.grade).points
    expect(at(50, 60)).toBeLessThan(at(0, 60))
    expect(at(0, 90)).toBeLessThan(at(0, 60))
  })
  it('counts two players\' damage against both health bars', () => {
    const alone = gradeLevel([player(100, 5)], 60, 60, S.grade).defence
    const together = gradeLevel([player(100, 5), player(0, 0, [])], 60, 60, S.grade)
    expect(together.defence).toBeGreaterThan(alone)
    expect(together.style).toBe(gradeLevel([player(0, 5)], 60, 60, S.grade).style)
  })
  it('splits exactly 100 points in the default pack', () => {
    expect(S.grade.defence + S.grade.style + S.grade.speed).toBe(100)
  })
})

describe('par', () => {
  it('uses the level\'s own, or a sensible guess', () => {
    const health = (t: string) => DEFAULT_CONFIG.enemyTypes[t].maxHealth
    expect(parTime({ ...LEVELS[0], par: 42 }, health, 5)).toBe(42)
    for (const level of LEVELS) {
      const par = parTime({ ...level, par: undefined }, health, DEFAULT_CONFIG.player.walkSpeed)
      expect(par).toBeGreaterThan(60)
      expect(par).toBeLessThan(300)
    }
  })
})
