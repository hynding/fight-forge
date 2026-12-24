// The fighters a player can choose. The first is the `player` settings; the
// others (the content's `fighters`) change parts of it: looks, body, speed,
// health, moves, how long they hold on. Pure; who picked whom is in the store.

import type { GameConfig, ModelRef, Vec3 } from '../config/defaults'
import type { MoveDef } from './moves'
import type { Moveset } from './moveset'

export interface FighterDef {
  name: string
  /** One line about how they fight, on the start menu. */
  blurb?: string
  /** Everything left out is the same as the `player` settings. */
  model?: ModelRef
  color?: string
  colliderHalfExtents?: Vec3
  maxHealth?: number
  walkSpeed?: number
  jumpVelocity?: number
  moveset?: Moveset
  /** Seconds they hold a grabbed enemy (default `actions.grab.holdTime`). */
  grabHold?: number
}

/** A fighter's id in the content's `fighters`; null is the first one, the `player` settings. */
export type FighterId = string | null

export type PlayerDef = GameConfig['player'] & { grabHold?: number }

type Fighters = Pick<GameConfig, 'player' | 'fighters'>

/** The player settings with a fighter's changes; the first fighter when there's none with that id. */
export const fighterPlayer = (config: Fighters, id: FighterId): PlayerDef => {
  const f = id === null ? undefined : config.fighters[id]
  return f ? { ...config.player, ...f } : config.player
}

/** Everyone who can be picked, the first fighter first. */
export const fighterIds = (config: Fighters): FighterId[] => [null, ...Object.keys(config.fighters)]

/** What each player picked last, by slot. */
export type FighterPicks = Readonly<Record<number, FighterId | undefined>>

/**
 * Who a player gets: their own pick if it's on offer, else the first fighter
 * for player 1, and for player 2 the first nobody else (`taken`) is playing.
 */
export const pickFighter = (config: Fighters, slot: number, picks: FighterPicks, taken: readonly FighterId[] = []): FighterId => {
  const ids = fighterIds(config)
  const own = picks[slot]
  if (own !== undefined && ids.includes(own)) return own
  if (slot === 1) return null
  return ids.find((id) => !taken.includes(id)) ?? null
}

export interface FighterRatings {
  power: number
  speed: number
  health: number
}

/** The hardest a move hits: itself or the throw it makes. */
const hits = (m: MoveDef): number => Math.max(m.damage, m.throw?.damage ?? 0)

/** Average damage over every move a fighter's own rows lead to. */
const movePower = (moveset: Moveset, moves: Readonly<Record<string, MoveDef>>): number => {
  const seen = new Set<string>()
  const visit = (id: string | undefined) => {
    if (id === undefined || seen.has(id) || !moves[id]) return
    seen.add(id)
    visit(moves[id].next)
  }
  moveset.forEach((t) => visit(t.move))
  const damage = [...seen].map((id) => hits(moves[id])).filter((d) => d > 0)
  return damage.length ? damage.reduce((a, b) => a + b, 0) / damage.length : 0
}

/** Each fighter's power, speed and health from 0 to 1, against the best of everyone on offer. */
export const fighterRatings = (config: Fighters & Pick<GameConfig, 'moves'>): Map<FighterId, FighterRatings> => {
  const raw = fighterIds(config).map((id) => {
    const p = fighterPlayer(config, id)
    return { id, power: movePower(p.moveset, config.moves), speed: p.walkSpeed, health: p.maxHealth }
  })
  const best = (k: keyof FighterRatings) => Math.max(1e-9, ...raw.map((r) => r[k]))
  const [power, speed, health] = [best('power'), best('speed'), best('health')]
  return new Map(raw.map((r) => [r.id, { power: r.power / power, speed: r.speed / speed, health: r.health / health }]))
}
