// Fighting well: combos that pay for hits and variety, and the grade a level
// ends with. Pure; the store keeps each player's combo and level stats, and
// `StyleSystem` runs the combo clock.

import type { Level } from './level'

export interface ScoringSettings {
  enemyKill: number
  /** Hits landed close together without being hurt. */
  combo: {
    /** Seconds after a hit before the combo ends. */
    window: number
    /** Fewer hits than this pay nothing. */
    minHits: number
    /** Points per hit, and per different move after the first. */
    perHit: number
    perMove: number
  }
  /** Points for finishing a level without taking damage. */
  noDamage: number
  grade: GradeSettings
}

export interface GradeSettings {
  /** How many points (they should add up to 100) each part is worth. */
  defence: number
  style: number
  speed: number
  /** The combo length and the number of different moves that earn full style. */
  targetCombo: number
  targetMoves: number
  /** Points needed for each grade; below C is a D. */
  s: number
  a: number
  b: number
  c: number
}

export interface Combo {
  hits: number
  /** The different moves used in it. */
  moves: readonly string[]
}

export const NO_COMBO: Combo = { hits: 0, moves: [] }

const withMove = (moves: readonly string[], move: string) => (moves.includes(move) ? moves : [...moves, move])

export const addHit = (c: Combo, move: string): Combo => ({ hits: c.hits + 1, moves: withMove(c.moves, move) })

/** What a combo pays when it ends. */
export const comboBonus = (c: Combo, s: ScoringSettings['combo']): number =>
  c.hits < s.minHits ? 0 : Math.round(c.hits * s.perHit + Math.max(0, c.moves.length - 1) * s.perMove)

/** What one player did in a level, for its grade. */
export interface LevelStats {
  damageTaken: number
  bestCombo: number
  /** The different moves that landed. */
  moves: readonly string[]
}

export const NO_STATS: LevelStats = { damageTaken: 0, bestCombo: 0, moves: [] }

export const statsWithHit = (s: LevelStats, combo: Combo, move: string): LevelStats => ({
  ...s,
  bestCombo: Math.max(s.bestCombo, combo.hits),
  moves: withMove(s.moves, move),
})

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D'
export const GRADES: readonly Grade[] = ['D', 'C', 'B', 'A', 'S']

export interface GradeResult {
  grade: Grade
  /** Out of 100. */
  points: number
  defence: number
  style: number
  speed: number
}

const unit = (v: number) => Math.min(1, Math.max(0, v))

/**
 * Defence falls to nothing at two full health bars of damage per player; style
 * is half the longest combo, half the different moves used (the best of either
 * player); speed is full up to par and gone at twice par.
 */
export const gradeLevel = (
  players: readonly { stats: LevelStats; maxHealth: number }[],
  time: number,
  par: number,
  g: GradeSettings
): GradeResult => {
  const health = players.reduce((n, p) => n + p.maxHealth, 0)
  const damage = players.reduce((n, p) => n + p.stats.damageTaken, 0)
  const bestCombo = Math.max(0, ...players.map((p) => p.stats.bestCombo))
  const moves = Math.max(0, ...players.map((p) => p.stats.moves.length))
  const defence = g.defence * unit(1 - damage / Math.max(1, health * 2))
  const style = g.style * (unit(bestCombo / g.targetCombo) + unit(moves / g.targetMoves)) * 0.5
  const speed = g.speed * unit(2 - time / Math.max(1, par))
  const points = Math.round(defence + style + speed)
  const grade: Grade = points >= g.s ? 'S' : points >= g.a ? 'A' : points >= g.b ? 'B' : points >= g.c ? 'C' : 'D'
  return { grade, points, defence: Math.round(defence), style: Math.round(style), speed: Math.round(speed) }
}

/** A level's target time: its own `par`, or a guess from its length and the health of everyone in it. */
export const parTime = (level: Level, healthOf: (enemyType: string) => number, walkSpeed: number): number => {
  if (level.par !== undefined) return level.par
  const fight = (type: string) => 1.5 + healthOf(type) / 20
  let seconds = 0
  for (const seg of level.segments) {
    seconds += (seg.length / Math.max(0.1, walkSpeed)) * 1.3
    for (const t of seg.triggers) {
      if (t.kind === 'boss') seconds += fight(t.enemy)
      if (t.kind === 'wave') for (const w of t.waves) for (const e of w.enemies) seconds += fight(e.type)
    }
  }
  return Math.round(seconds)
}
