// Damage to an enemy from anything the player does (a hit, a throw, a thrown
// enemy): the store update, the KO sound, and a drop where it fell.

import { useGameStore } from '../store/gameStore'
import { getConfig } from '../content/active'
import { rollDrop } from '../sim/pickups'
import { playSound } from '../audio/engine'
import { isPlayerId, slotOf } from '../sim/players'
import { feelKo, type FeelState } from '../sim/feel'
import type { FighterRuntime } from '../sim/fighter'

/** How a hit that may be a knockout sends the body flying. */
export interface Blow {
  feel: FeelState
  /** The enemy's runtime (which way it faces). */
  target: FighterRuntime
  /** Knockback direction along X (±1), and speeds. */
  dirX: number
  knockback: { x: number; y: number }
}

/**
 * Deals `damage` to enemy `id` standing at `at`; returns whether it was
 * defeated. A beaten enemy leaves the store at once, and its body flies off
 * with the `blow`. A KO by a player (`by`, a fighter name) is credited to them.
 */
export const hurtEnemy = (id: string, damage: number, at: { x: number; y: number; z: number }, blow: Blow, by?: string): boolean => {
  const store = useGameStore.getState()
  const enemy = store.enemies.find((e) => e.id === id)
  if (!enemy || damage <= 0) return false
  store.damageEnemy(id, damage, by && isPlayerId(by) ? slotOf(by) : undefined)
  const defeated = !useGameStore.getState().enemies.some((e) => e.id === id)
  if (!defeated) return false
  const config = getConfig()
  playSound(config.audio.ko)
  const def = config.enemyTypes[enemy.type]
  if (def) {
    const halfHeight = (def.colliderHalfExtents ?? config.body.colliderHalfExtents)[1] * def.scale
    feelKo(blow.feel, config.feel, {
      id,
      type: enemy.type,
      // A boss falls in its last phase's colour.
      color: def.boss?.phases.reduce((c, p) => p.color ?? c, def.color) ?? def.color,
      at: { x: at.x, y: at.y, z: at.z },
      dirX: blow.dirX,
      knockback: blow.knockback,
      facing: blow.target.facing.x,
      floorY: config.stage.floorThickness / 2 + halfHeight,
    })
  }
  const dropped = rollDrop(def?.drop)
  if (dropped) useGameStore.getState().spawnPickup({ id: `drop-${id}`, pickup: dropped, x: at.x, z: at.z })
  return true
}
