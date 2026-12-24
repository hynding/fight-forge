// One hit landing on a fighter, from a move's hitbox (CombatSystem) or a
// projectile (ProjectileSystem): guard, poise, armor, the reaction and
// knockback, sound, feel, rumble, meter, and the damage itself.

import type { RapierRigidBody } from '@react-three/rapier'
import { useGameStore } from '../store/gameStore'
import { getConfig } from '../content/active'
import { interruptMove, type HitReaction } from '../sim/moves'
import { applyBlockstun, applyHit } from '../sim/reactions'
import { blockedHit, facesAttacker } from '../sim/defense'
import { poiseHit } from '../sim/boss'
import { scaledDamage } from '../sim/rules'
import type { FighterRuntime } from '../sim/fighter'
import { playSound } from '../audio/engine'
import { feelHit, rumbleFor, type FeelState } from '../sim/feel'
import { rumble } from '../input/gamepads'
import { hurtEnemy } from './enemyDamage'
import { dropWeapon } from './weaponDrops'
import { propBox } from '../sim/props'
import { rollDrop } from '../sim/pickups'
import { boxesOverlap, type Box } from '../sim/combat'
import { isPlayerId, slotOf } from '../sim/players'

export interface LandedHit {
  /** Who it's from (a player id like `p1`, or an enemy id), for meter and rumble. */
  attacker: string
  target: string
  targetRuntime: FighterRuntime
  targetBody: RapierRigidBody
  /** Where the hit comes from along X: a target facing it can guard. */
  fromX: number
  /** Knockback direction along X (±1). */
  dirX: number
  damage: number
  reaction: HitReaction
  hitSound?: string
  /** The move (or projectile) id, for combos. */
  move: string
  /** Guarding doesn't help (a truck). */
  unblockable?: boolean
  /** Where the sparks go. */
  at: { x: number; y: number }
}

/**
 * Applies a hit that already passed the overlap, invulnerability and dodge
 * checks. A target guarding toward `fromX` blocks: chip damage, blockstun, a
 * short push. Otherwise a boss's poise may soften a knockdown, and armor that
 * covers the hitstun takes the damage without flinching.
 */
export const landHit = (feel: FeelState, h: LandedHit): void => {
  const { target: targetName, targetRuntime: target, targetBody } = h
  const config = getConfig()
  const store = useGameStore.getState()
  const t = targetBody.translation()
  const v = targetBody.linvel()
  let damage = h.damage
  let reaction = h.reaction
  const audio = config.audio
  const toPlayer = isPlayerId(targetName)
  const byPlayer = isPlayerId(h.attacker)
  const guarded = !h.unblockable && target.blocking && facesAttacker(target.facing.x, t.x, h.fromX)
  if (guarded) playSound(audio.block)
  else playSound(toPlayer ? (audio.hurt ?? h.hitSound ?? audio.hit) : (h.hitSound ?? audio.hit))
  if (guarded) {
    const blocked = blockedHit(h, config.actions.block)
    damage = blocked.damage
    applyBlockstun(target.reaction, blocked.blockstun)
    target.velocity = { x: h.dirX * blocked.knockbackX, z: 0 }
    targetBody.setLinvel({ x: h.dirX * blocked.knockbackX, y: v.y, z: 0 }, true)
    interruptMove(target.move)
  } else {
    // A boss's poise turns early knockdowns into staggers.
    reaction = target.poise ? poiseHit(target.poise.state, target.poise.config, h.reaction) : h.reaction
    if (reaction.knockdown || reaction.hitstun > target.armor) {
      applyHit(target.reaction, reaction, config.reactions)
      const kb = reaction.knockback
      target.velocity = { x: h.dirX * kb.x, z: 0 }
      targetBody.setLinvel({ x: h.dirX * kb.x, y: kb.y > 0 ? kb.y : v.y, z: 0 }, true)
      interruptMove(target.move)
    }
    // Otherwise super armor: the target takes the damage without flinching.
  }

  // Hit-stop, shake, sparks, dust and the damage number.
  const rules = config.rules
  const shown = toPlayer ? scaledDamage(damage, rules.difficulty.damageTaken) : damage
  const enemy = toPlayer ? undefined : store.enemies.find((e) => e.id === targetName)
  const knockedOut = !!enemy && enemy.health - damage <= 0
  feelHit(feel, config.feel, {
    at: { x: (h.at.x + t.x) / 2, y: h.at.y, z: t.z + 0.3 },
    feet: { x: t.x, y: t.y - target.hurtbox.y, z: t.z },
    damage: shown,
    guarded,
    toPlayer,
    down: (!guarded && !!reaction.knockdown) || knockedOut,
  })
  // Each player's own pad: the one hit, and the one who hit.
  if (toPlayer)
    rumble(rumbleFor(config.feel, { damage: shown, toPlayer, byPlayer: false, ko: knockedOut }), config.feel.rumble.duration, slotOf(targetName))
  if (byPlayer)
    rumble(rumbleFor(config.feel, { damage: shown, toPlayer: false, byPlayer, ko: knockedOut }), config.feel.rumble.duration, slotOf(h.attacker))
  // Knocked down or out: the weapon falls at its feet.
  if ((!guarded && reaction.knockdown) || knockedOut) dropWeapon(target, t)

  if (damage <= 0) return
  // A player's special meter fills from hits they land and take.
  const meter = rules.meter
  if (byPlayer) store.gainMeter(slotOf(h.attacker), damage * meter.perDamageDealt)
  if (toPlayer) {
    store.gainMeter(slotOf(targetName), shown * meter.perDamageTaken)
    if (shown > 0) store.damagePlayer(slotOf(targetName), shown, guarded)
  } else {
    if (byPlayer) store.landCombo(slotOf(h.attacker), h.move)
    hurtEnemy(targetName, damage, t, { feel, target, dirX: h.dirX, knockback: h.reaction.knockback }, h.attacker)
  }
}

/**
 * The player's hits break breakable props: each prop overlapping `box` that
 * isn't in `hit` yet takes `damage` (and may drop a pickup when it breaks).
 * Returns how many it hit.
 */
export const hitProps = (box: Box, hit: Set<string>, damage: number, hitSound?: string): number => {
  let count = 0
  const config = getConfig()
  const floorTop = config.stage.floorThickness / 2
  for (const prop of useGameStore.getState().props) {
    const def = config.props[prop.prop]
    if (!def?.breakable || hit.has(prop.id)) continue
    if (!boxesOverlap(box, propBox(prop, def, floorTop))) continue
    hit.add(prop.id)
    count++
    playSound(hitSound ?? config.audio.hit)
    if (!useGameStore.getState().damageProp(prop.id, damage)) continue
    const dropped = rollDrop(def.breakable.drop)
    if (dropped) useGameStore.getState().spawnPickup({ id: `drop-${prop.id}`, pickup: dropped, x: prop.x, z: prop.z })
  }
  return count
}
