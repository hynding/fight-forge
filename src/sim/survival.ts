// Survival mode: endless waves in a one-screen arena until every life is
// gone. Each wave is built from a seed by spending a budget that grows with
// the wave number on the enemy types allowed by then. How many come is
// capped, so later waves bring tougher types and more health, not only more
// bodies. Pure TS; LevelDirector feeds each wave to the level runtime as
// triggers, so waves, locks, bosses and hazards work as they do in a level.

import { seededRandom } from './attacks'
import type { HazardTrigger, Level, LevelRuntime, PlacedTrigger, SpawnDef } from './level'
import type { PropPlacement } from './props'

export interface SurvivalEnemy {
  /** Enemy type id. */
  type: string
  /** What one takes out of a wave's budget: roughly how tough it is. */
  cost: number
  /** The first wave it can appear in. */
  fromWave: number
}

export interface SurvivalSettings {
  /** Offer survival on the start menu. */
  enabled: boolean
  /** The arena's name. */
  name: string
  theme: string
  music?: string
  /** Arena length; the fight is held on the screen in the middle of it. */
  length: number
  props: PropPlacement[]
  /** Seconds before the first wave and between waves. */
  breather: number
  budget: { start: number; perWave: number }
  /** The most enemies in one wave, and alive at once (the rest come in as others fall). */
  maxEnemies: number
  maxAlive: number
  /** Added to every enemy's health for each wave after the first (0.05 = 5%). */
  healthPerWave: number
  /** The most of a wave one enemy type may be, while there is another to send (0.5 = half). */
  maxShare: number
  /** Seconds between arrivals. */
  spawnGap: number
  enemies: SurvivalEnemy[]
  /** Every `every`th wave is a boss (taking turns), with helpers for `budget` of the wave's budget. */
  bosses: { every: number; types: string[]; budget: number; music?: string }
  /** Every `every`th wave also has one of these (taking turns). */
  hazards: { every: number; options: Omit<HazardTrigger, 'kind' | 'at'>[] }
  /** Pickups left after every `every`th wave. */
  drops: { pickup: string; every: number }[]
  /** Points for clearing a wave, times its number. */
  waveBonus: number
}

/** What comes in a wave. */
export interface SurvivalWave {
  enemies: SpawnDef[]
  boss: string | null
  hazard: SurvivalSettings['hazards']['options'][number] | null
}

export const waveBudget = (cfg: SurvivalSettings, n: number): number => cfg.budget.start + cfg.budget.perWave * (n - 1)

/** Enemy health in wave `n`, as a multiple of the type's own. */
export const waveHealth = (cfg: SurvivalSettings, n: number): number => 1 + cfg.healthPerWave * Math.max(0, n - 1)

/** The `every`th, `2 × every`th… wave takes the next item of `list` in turn. */
const takeTurn = <T>(list: readonly T[], every: number, n: number): T | null =>
  list.length > 0 && n % every === 0 ? list[(n / every - 1) % list.length] : null

/** Enemy types for `budget`: each pick is near what's left per place, so a full wave trades up instead of growing. */
const spend = (cfg: SurvivalSettings, budget: number, n: number, random: () => number): string[] => {
  const allowed = cfg.enemies.filter((e) => e.fromWave <= n)
  const picked: string[] = []
  let left = budget
  while (picked.length < cfg.maxEnemies) {
    const affordable = allowed.filter((e) => e.cost <= left + 1e-9)
    if (affordable.length === 0) break
    const cap = Math.max(1, Math.ceil((picked.length + 1) * cfg.maxShare))
    const varied = affordable.filter((e) => picked.filter((t) => t === e.type).length < cap)
    const from = varied.length > 0 ? varied : affordable
    const aim = left / (cfg.maxEnemies - picked.length)
    const weights = from.map((e) => 1 / (1 + Math.abs(e.cost - aim)))
    let roll = random() * weights.reduce((a, b) => a + b, 0)
    let choice = from[from.length - 1]
    for (let i = 0; i < from.length; i++) {
      roll -= weights[i]
      if (roll < 0) {
        choice = from[i]
        break
      }
    }
    picked.push(choice.type)
    left -= choice.cost
  }
  return picked
}

/** Wave `n` (from 1) of the run with this seed. */
export const buildWave = (cfg: SurvivalSettings, n: number, seed: string): SurvivalWave => {
  const random = seededRandom(`${seed}:${n}`)
  const boss = takeTurn(cfg.bosses.types, cfg.bosses.every, n)
  const types = spend(cfg, waveBudget(cfg, n) * (boss ? cfg.bosses.budget : 1), n, random)
  // A wave always has somebody in it.
  if (types.length === 0 && !boss) {
    const cheapest = cfg.enemies.filter((e) => e.fromWave <= n).sort((a, b) => a.cost - b.cost)[0]
    if (cheapest) types.push(cheapest.type)
  }
  return {
    // From both sides in turn, across the lane.
    enemies: types.map((type, i) => ({ type, from: i % 2 ? 'left' : 'right', depth: random(), delay: i * cfg.spawnGap })),
    boss,
    hazard: takeTurn(cfg.hazards.options, cfg.hazards.every, n),
  }
}

/** A wave as level triggers: one locked fight. */
export const waveTriggers = (cfg: SurvivalSettings, wave: SurvivalWave): PlacedTrigger[] => {
  const out: PlacedTrigger[] = []
  if (wave.enemies.length > 0) out.push({ kind: 'wave', at: 0, x: 0, lock: true, waves: [{ enemies: wave.enemies, maxAlive: cfg.maxAlive }] })
  if (wave.boss) out.push({ kind: 'boss', at: 0, x: 0, enemy: wave.boss, from: 'right', music: cfg.bosses.music, endsLevel: false })
  if (wave.hazard) out.push({ kind: 'hazard', at: 0, x: 0, ...wave.hazard })
  return out
}

/** The arena, as a level with nothing in it but its props. */
export const survivalLevel = (cfg: SurvivalSettings): Level => ({
  id: 'survival',
  name: cfg.name,
  theme: cfg.theme,
  music: cfg.music,
  segments: [{ length: cfg.length, triggers: [], props: cfg.props }],
})

export interface SurvivalRuntime {
  seed: string
  /** The wave under way, or the last one cleared during a breather (0 before the first). */
  wave: number
  phase: 'breather' | 'fight'
  /** Seconds of breather left. */
  timeLeft: number
}

export const createSurvivalRuntime = (cfg: SurvivalSettings, seed: string): SurvivalRuntime => ({
  seed,
  wave: 0,
  phase: 'breather',
  timeLeft: cfg.breather,
})

export type SurvivalEvent = { kind: 'start'; wave: number } | { kind: 'cleared'; wave: number; drops: string[]; bonus: number }

/**
 * Advances a survival run by `dt`, just before the level runtime's own step:
 * after a breather it hands `level` the next wave's triggers, and once that
 * fight is won it reports the reward and starts the next breather.
 */
export const stepSurvival = (rt: SurvivalRuntime, level: LevelRuntime, cfg: SurvivalSettings, dt: number): SurvivalEvent[] => {
  if (rt.phase === 'breather') {
    rt.timeLeft -= dt
    if (rt.timeLeft > 1e-9) return []
    rt.wave++
    rt.phase = 'fight'
    level.triggers.push(...waveTriggers(cfg, buildWave(cfg, rt.wave, rt.seed)))
    return [{ kind: 'start', wave: rt.wave }]
  }
  if (level.next < level.triggers.length || level.lockX !== null) return []
  rt.phase = 'breather'
  rt.timeLeft = cfg.breather
  const drops = cfg.drops.filter((d) => rt.wave % d.every === 0).map((d) => d.pickup)
  return [{ kind: 'cleared', wave: rt.wave, drops, bonus: cfg.waveBonus * rt.wave }]
}
