import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { improve, loadRecords, parseRecords, recordKey, saveRecord, type LevelRecord } from './records'

const rec = (score: number, grade: LevelRecord['grade'], time: number): LevelRecord => ({ score, grade, time })

describe('records', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('improves the score, grade and time separately', () => {
    expect(improve(undefined, rec(10, 'B', 90))).toEqual(rec(10, 'B', 90))
    expect(improve(rec(10, 'B', 90), rec(20, 'C', 80))).toEqual(rec(20, 'B', 80))
  })
  it('names who set the score', () => {
    const wren = { ...rec(20, 'B', 90), fighter: 'WREN' }
    expect(improve(wren, { ...rec(10, 'A', 80), fighter: 'ACE' })).toEqual({ ...rec(20, 'A', 80), fighter: 'WREN' })
    expect(improve(wren, { ...rec(30, 'C', 99), fighter: 'ACE' }).fighter).toBe('ACE')
    expect(improve(rec(20, 'B', 90), rec(30, 'B', 90))).not.toHaveProperty('fighter')
  })
  it('drops broken entries', () => {
    expect(parseRecords({ a: rec(1, 'S', 2), b: { score: 'x' }, c: null, d: rec(1, 'Z' as 'S', 2) })).toEqual({ a: rec(1, 'S', 2) })
    expect(parseRecords([1])).toEqual({})
  })
  it('saves the best and returns the one before', () => {
    const key = recordKey('default', 'level-1', 1)
    expect(saveRecord(key, rec(100, 'B', 60))).toBeUndefined()
    expect(saveRecord(key, rec(50, 'A', 70))).toEqual(rec(100, 'B', 60))
    expect(loadRecords()[key]).toEqual(rec(100, 'A', 60))
    expect(loadRecords()[recordKey('default', 'level-1', 2)]).toBeUndefined()
  })
  it('does without storage', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(loadRecords()).toEqual({})
    expect(saveRecord('k', rec(1, 'D', 1))).toBeUndefined()
  })
})
