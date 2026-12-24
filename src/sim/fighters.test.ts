import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../config/defaults'
import { comboChain } from '../forge/fighter'
import { fighterIds, fighterPlayer, fighterRatings, pickFighter } from './fighters'
import { createMoveRunner, stepMoves } from './moves'
import { SIM_STEP } from './loop'

const C = DEFAULT_CONFIG

describe('fighterPlayer', () => {
  it('is the player settings with the fighter\'s changes', () => {
    expect(fighterPlayer(C, null)).toBe(C.player)
    expect(fighterPlayer(C, 'nobody')).toBe(C.player)
    const wren = fighterPlayer(C, 'wren')
    expect(wren).toMatchObject({ name: 'WREN', maxHealth: C.fighters.wren.maxHealth, deceleration: C.player.deceleration, spawnPosition: C.player.spawnPosition })
  })
})

describe('pickFighter', () => {
  it('takes the pick while it is on offer', () => {
    expect(pickFighter(C, 1, { 1: 'bruno' })).toBe('bruno')
    expect(pickFighter(C, 1, { 1: 'gone' })).toBeNull()
    expect(pickFighter(C, 2, { 2: null }, [null])).toBeNull()
  })
  it('gives player 2 the first fighter nobody is playing', () => {
    expect(pickFighter(C, 2, {}, [null])).toBe('wren')
    expect(pickFighter(C, 2, {}, ['wren'])).toBeNull()
    expect(pickFighter({ ...C, fighters: {} }, 2, {}, [null])).toBeNull()
  })
})

describe('the default fighters', () => {
  it('are quick, all-round and heavy', () => {
    const r = fighterRatings(C)
    const [ace, wren, bruno] = fighterIds(C).map((id) => r.get(id)!)
    expect(wren.speed).toBe(1)
    expect(wren.speed).toBeGreaterThan(ace.speed)
    expect(ace.speed).toBeGreaterThan(bruno.speed)
    expect(bruno).toMatchObject({ power: 1, health: 1 })
    expect(ace.power).toBeGreaterThan(wren.power)
    expect(ace.health).toBeGreaterThan(wren.health)
  })
  it('each have a combo of their own', () => {
    const chains = fighterIds(C).map((id) => comboChain({}, fighterPlayer(C, id).moveset as never))
    for (const chain of chains) expect(chain.length).toBeGreaterThanOrEqual(3)
    expect(new Set(chains.flat()).size).toBe(chains.flat().length)
  })
  it('WREN kicks twice in one jump', () => {
    const { moveset, jumpVelocity } = fighterPlayer(C, 'wren')
    const hop = moveset.find((t) => t.when === 'air')!.move
    const second = C.moves[hop].next!
    const m = createMoveRunner()
    const seen = new Set<string>()
    for (let t = 0; t < 0.6; t += SIM_STEP) {
      // A tap every tenth of a second.
      const tap = Math.round(t / SIM_STEP) % 6 === 0 ? 'attack' : null
      stepMoves(m, tap, SIM_STEP, C.moves, m.move === null && !seen.has(hop) ? hop : null)
      if (m.move) seen.add(m.move)
    }
    expect([...seen]).toEqual([hop, second])
    // Both fit in the jump.
    const time = [hop, second].reduce((s, id) => s + C.moves[id].startup + C.moves[id].active, 0)
    expect(time).toBeLessThan((2 * jumpVelocity) / Math.abs(C.physics.gravity[1]))
  })
})
