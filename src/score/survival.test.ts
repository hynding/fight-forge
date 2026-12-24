import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadSurvivalRecords, saveSurvivalRecord, survivalKey } from './survival'

describe('survival records', () => {
  let store: Map<string, string>
  beforeEach(() => {
    store = new Map()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the best of each part, apart for one and two players', () => {
    const key = survivalKey('default', 1)
    expect(saveSurvivalRecord(key, { wave: 6, score: 900, time: 100 })).toBeUndefined()
    expect(saveSurvivalRecord(key, { wave: 4, score: 1200, time: 80 })).toEqual({ wave: 6, score: 900, time: 100 })
    expect(loadSurvivalRecords()).toEqual({ [key]: { wave: 6, score: 1200, time: 100 } })
    expect(loadSurvivalRecords()[survivalKey('default', 2)]).toBeUndefined()
  })
  it('ignores broken entries and does without storage', () => {
    store.set('fight-forge.survival.v1', '{"a":{"wave":"x"},"b":{"wave":1,"score":2,"time":3}}')
    expect(loadSurvivalRecords()).toEqual({ b: { wave: 1, score: 2, time: 3 } })
    vi.stubGlobal('localStorage', undefined)
    expect(loadSurvivalRecords()).toEqual({})
    expect(saveSurvivalRecord('k', { wave: 1, score: 1, time: 1 })).toBeUndefined()
  })
})
