import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../config/defaults'
import { SIM_STEP } from './loop'
import { MAX_FALLEN, addFallen, fallenGone, fallenOpacity, launchFallen, stepFallen, type KoLaunch } from './knockout'

const S = DEFAULT_CONFIG.feel.ko
const GRAVITY = DEFAULT_CONFIG.physics.gravity[1]
const BOUNDS = { minX: 0, maxX: 100, minZ: -3, maxZ: 3 }
const launch: KoLaunch = {
  id: 'e1',
  type: 'BASIC',
  color: '#00ff00',
  at: { x: 50, y: 1.25, z: 0 },
  dirX: 1,
  knockback: { x: 1, y: 0 },
  facing: -1,
  floorY: 1.25,
}

describe('knockouts', () => {
  it('launches at least at the KO speed, and further from a harder hit', () => {
    expect(launchFallen(launch, S)).toMatchObject({ vx: S.launch.x, vy: S.launch.y })
    expect(launchFallen({ ...launch, dirX: -1, knockback: { x: 12, y: 9 } }, S)).toMatchObject({ vx: -12, vy: 9 })
  })

  it('flies back, lands once, comes to rest and fades', () => {
    const f = launchFallen(launch, S)
    let peak = 0
    let landings = 0
    let steps = 0
    while (!fallenGone(f, S) && steps++ < 600) {
      if (stepFallen(f, SIM_STEP, GRAVITY, BOUNDS)) landings++
      peak = Math.max(peak, f.y)
      expect(f.y).toBeGreaterThanOrEqual(launch.floorY)
      if (f.still === null) expect(fallenOpacity(f, S)).toBe(1)
    }
    expect(peak).toBeGreaterThan(launch.floorY + 0.4)
    expect(landings).toBe(1)
    expect(f.x).toBeGreaterThan(52)
    expect(fallenOpacity(f, S)).toBeCloseTo(0, 5)
    expect(steps * SIM_STEP).toBeLessThan(3)
  })

  it('stays inside the stage', () => {
    const f = launchFallen({ ...launch, at: { ...launch.at, x: 99 } }, S)
    for (let i = 0; i < 120; i++) stepFallen(f, SIM_STEP, GRAVITY, BOUNDS)
    expect(f.x).toBe(100)
  })

  it('keeps only the newest bodies', () => {
    let list = addFallen([], launchFallen(launch, S))
    for (let i = 0; i < MAX_FALLEN; i++) list = addFallen(list, launchFallen({ ...launch, id: `n${i}` }, S))
    expect(list).toHaveLength(MAX_FALLEN)
    expect(list[0].id).toBe('n0')
  })

  it('the full light combo knocks out a basic enemy', () => {
    const { moves, enemyTypes, player } = DEFAULT_CONFIG
    let id: string | undefined = player.moveset[player.moveset.length - 1].move
    let damage = 0
    while (id) {
      damage += moves[id].damage
      id = moves[id].next
    }
    expect(damage).toBeGreaterThanOrEqual(enemyTypes.BASIC.maxHealth)
  })
})
