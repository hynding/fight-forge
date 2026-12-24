import { useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import type { RapierRigidBody } from '@react-three/rapier'
import { Color, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three'
import { getConfig } from '../content/active'
import { SYSTEM_ORDER } from '../sim/loop'
import { useFeel, useSimSystem } from '../sim/simContext'
import { boxesOverlap } from '../sim/combat'
import { isInvulnerable } from '../sim/reactions'
import { isDodging } from '../sim/defense'
import { feelDust } from '../sim/feel'
import { hazardBox, hazardMark, stepHazards, type HazardPart, type HazardWorld } from '../sim/hazards'
import type { FighterRuntime } from '../sim/fighter'
import type { StageView } from '../sim/stage'
import { playSound } from '../audio/engine'
import { hitProps, landHit } from './landHit'
import { activePlayerIds, fighterBody, type ScenePlayers } from './scenePlayers'

interface Props {
  world: HazardWorld
  view: StageView
  players: ScenePlayers
  runtimes: Map<string, FighterRuntime>
  enemyRefs: Map<string, RefObject<RapierRigidBody>>
  stageLength: number
}

/**
 * The `hazards` sim system and its drawing. A hazard hits everyone in its
 * way once, enemies as well as players; a guard doesn't stop it, a dodge
 * goes through it. It breaks breakable props. A knockout it scores belongs
 * to nobody (the team's score still counts it).
 */
export const Hazards = ({ world, view, players, runtimes, enemyRefs, stageLength }: Props) => {
  const feel = useFeel()

  useSimSystem('hazards', SYSTEM_ORDER.hazards, (dt) => {
    if (!world.runs.length && !world.list.length) return
    const config = getConfig()
    const floorTop = config.stage.floorThickness / 2
    const events = stepHazards(
      world,
      config.hazards,
      {
        cameraX: view.cameraX,
        halfWidth: view.halfWidth,
        stageLength,
        depthBand: config.stage.depthBand,
        locked: view.lockX !== null,
        players: activePlayerIds().flatMap((id) => {
          const p = players.positions.get(id)
          return p ? [{ x: p.x, z: p.z }] : []
        }),
        random: Math.random,
      },
      dt
    )
    for (const h of events.warned) playSound(config.hazards[h.def].warnSound)
    for (const h of events.arrived) {
      const def = config.hazards[h.def]
      playSound(def.sound)
      if (def.kind === 'drop') feelDust(feel, config.feel, { x: h.x, y: floorTop, z: h.z })
    }

    for (const h of world.list) {
      if (h.phase !== 'live') continue
      const def = config.hazards[h.def]
      const box = hazardBox(h, def, floorTop)
      for (const name of [...activePlayerIds(), ...enemyRefs.keys()]) {
        const target = runtimes.get(name)
        const body = fighterBody(players, enemyRefs, name)
        if (h.hit.has(name) || !target || !body) continue
        const t = body.translation()
        if (!boxesOverlap(box, { center: t, half: target.hurtbox })) continue
        if (isInvulnerable(target.reaction) || isDodging(target.dodge)) continue
        h.hit.add(name)
        // A sweep knocks them along its way, a drop away from where it lands.
        const dirX = def.kind === 'sweep' ? h.dirX : t.x >= h.x ? 1 : -1
        landHit(feel, {
          attacker: `hazard-${h.key}`,
          target: name,
          targetRuntime: target,
          targetBody: body,
          fromX: t.x - dirX,
          dirX,
          damage: def.damage,
          reaction: def.reaction,
          hitSound: def.hitSound,
          move: h.def,
          unblockable: true,
          at: { x: t.x, y: t.y },
        })
      }
      hitProps(box, h.hit, def.damage, def.hitSound)
    }
  })

  return <HazardMeshes world={world} />
}

const CAPACITY = 64
type MeshKind = HazardPart['shape'] | 'boxGlow' | 'cylinderGlow' | 'sphereGlow' | 'mark'
const KINDS: MeshKind[] = ['box', 'cylinder', 'sphere', 'boxGlow', 'cylinderGlow', 'sphereGlow', 'mark']
// Amber, not red: red means hurt.
const MARK_COLOR = '#ffb020'
const UP = new Vector3(0, 1, 0)

/** The shapes hazards are made of, and the marks on the ground, one instanced mesh each. */
const HazardMeshes = ({ world }: { world: HazardWorld }) => {
  const meshes = useRef<Partial<Record<MeshKind, InstancedMesh | null>>>({})
  const tmp = useMemo(() => ({ m: new Matrix4(), p: new Vector3(), s: new Vector3(), q: new Quaternion(), c: new Color() }), [])

  useFrame(() => {
    const config = getConfig()
    const floorTop = config.stage.floorThickness / 2
    const counts = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<MeshKind, number>
    const put = (kind: MeshKind, color: string, dim = 1) => {
      const mesh = meshes.current[kind]
      if (!mesh || counts[kind] >= CAPACITY) return
      const i = counts[kind]++
      mesh.setMatrixAt(i, tmp.m.compose(tmp.p, tmp.q, tmp.s))
      mesh.setColorAt(i, tmp.c.set(color).multiplyScalar(dim))
    }
    for (const h of world.list) {
      const def = config.hazards[h.def]
      if (!def) continue
      tmp.q.identity()
      // The mark flashes faster as it gets close, and stays ahead of a sweep and under a falling one.
      const mark = hazardMark(h, def)
      const near = h.phase === 'warn' ? h.age / def.warning : 1
      const lit = near === 1 || Math.sin(h.age * (8 + near * 22)) > -0.2
      tmp.p.set(mark.x, floorTop + 0.02, mark.z)
      tmp.s.set(mark.width, 0.02, mark.depth)
      put('mark', MARK_COLOR, lit ? 1 : 0.35)
      if (h.phase !== 'live') continue
      tmp.q.setFromAxisAngle(UP, h.dirX > 0 ? 0 : Math.PI)
      for (const part of def.parts) {
        const [w, height, d] = part.size
        tmp.p.set(h.x + h.dirX * part.at[0], floorTop + h.y + part.at[1], h.z + part.at[2])
        if (part.shape === 'box') tmp.s.set(w, height, d)
        else if (part.shape === 'cylinder') tmp.s.set(w, height, w)
        else tmp.s.setScalar(w)
        put(part.glow ? `${part.shape}Glow` : part.shape, part.color)
      }
    }
    for (const kind of KINDS) {
      const mesh = meshes.current[kind]
      if (!mesh) continue
      mesh.count = counts[kind]
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  })

  return (
    <>
      {KINDS.map((kind) => (
        <instancedMesh key={kind} ref={(m) => (meshes.current[kind] = m)} args={[undefined, undefined, CAPACITY]} frustumCulled={false} castShadow={kind !== 'mark'}>
          {kind.startsWith('cylinder') ? <cylinderGeometry args={[0.5, 0.5, 1, 16]} /> : kind.startsWith('sphere') ? <sphereGeometry args={[0.5, 14, 10]} /> : <boxGeometry args={[1, 1, 1]} />}
          {kind === 'mark' ? (
            <meshBasicMaterial transparent opacity={0.45} depthWrite={false} toneMapped={false} />
          ) : kind.endsWith('Glow') ? (
            <meshBasicMaterial toneMapped={false} />
          ) : (
            <meshStandardMaterial />
          )}
        </instancedMesh>
      ))}
    </>
  )
}
