import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Group } from 'three'
import { getConfig } from '../content/active'
import { playSound } from '../audio/engine'
import { SYSTEM_ORDER } from '../sim/loop'
import { useFeel, useSimSystem } from '../sim/simContext'
import { createFighterRuntime, facingToYaw } from '../sim/fighter'
import { fallenGone, fallenOpacity, stepFallen, type Fallen } from '../sim/knockout'
import { feelDust } from '../sim/feel'
import { stageBounds } from '../sim/stage'
import { FighterModel } from './FighterModel'

const Body = ({ body }: { body: Fallen }) => {
  const group = useRef<Group>(null)
  const def = getConfig().enemyTypes[body.type]
  // The model plays its `dead` clip from a runtime nothing steps.
  const runtime = useMemo(() => ({ ...createFighterRuntime(), state: 'dead' as const, facing: { x: body.facing, z: 0 } }), [body])
  const still = useRef(0)
  const moving = useRef(false)
  useFrame(() => {
    const g = group.current
    if (!g) return
    g.position.set(body.x, body.y, body.z)
    // Boxes can't fade like a glTF model does (or play a fall), so they shrink away.
    if (def?.model.kind === 'procedural') g.scale.setScalar(Math.max(0.001, fallenOpacity(body, getConfig().feel.ko)))
  })
  if (!def) return null
  return (
    <group ref={group} position={[body.x, body.y, body.z]} rotation={[0, facingToYaw(runtime.facing), 0]}>
      <FighterModel
        model={def.model}
        color={body.color}
        emissive="#000000"
        emissiveIntensity={0}
        scale={def.scale}
        runtime={runtime}
        opacity={() => fallenOpacity(body, getConfig().feel.ko)}
        animationTimeRef={still}
        isMovingRef={moving}
      />
    </group>
  )
}

/**
 * Knocked-out enemies flying back, landing and fading (`feel.fallen`, added by
 * `hurtEnemy`). They step with the sim, so hit-stop, slow motion and pausing
 * hold them like the rest of the fight. For show only: no colliders.
 */
export const FallenBodies = ({ stageLength }: { stageLength: number }) => {
  const feel = useFeel()
  const [bodies, setBodies] = useState(feel.fallen)

  useSimSystem('fallen', SYSTEM_ORDER.fallen, (dt) => {
    if (!feel.fallen.length) return
    const config = getConfig()
    const bounds = stageBounds(stageLength, config.stage.depthBand)
    for (const f of feel.fallen) {
      if (!stepFallen(f, dt, config.physics.gravity[1], bounds)) continue
      feelDust(feel, config.feel, { x: f.x, y: config.stage.floorThickness / 2, z: f.z })
      playSound(config.audio.land)
    }
    if (feel.fallen.some((f) => fallenGone(f, config.feel.ko))) feel.fallen = feel.fallen.filter((f) => !fallenGone(f, config.feel.ko))
  })

  useFrame(() => {
    if (feel.fallen !== bodies) setBodies(feel.fallen)
  })
  // A restart remounts the scene with a fresh feel state; nothing to clean up but the list.
  useEffect(() => () => void (feel.fallen = []), [feel])

  return (
    <>
      {bodies.map((b) => (
        <Body key={b.id} body={b} />
      ))}
    </>
  )
}
