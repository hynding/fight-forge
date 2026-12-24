// The best survival runs, kept in this browser like the level bests: apart
// for each set of packs (`contentKey`) and number of players.

import { whoSet } from './records'

export interface SurvivalRecord {
  /** The wave reached. */
  wave: number
  score: number
  /** Seconds survived. */
  time: number
  /** Who set the score, if the pack names its fighters. */
  fighter?: string
}

export type SurvivalRecords = Readonly<Record<string, SurvivalRecord>>

const KEY = 'fight-forge.survival.v1'

export const survivalKey = (content: string, players: number): string => `${content}|${players}p`

const isRecord = (v: unknown): v is SurvivalRecord => {
  const r = v as Partial<SurvivalRecord> | null
  return !!r && typeof r === 'object' && Number.isFinite(r.wave) && Number.isFinite(r.score) && Number.isFinite(r.time)
}

export const loadSurvivalRecords = (): SurvivalRecords => {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.fromEntries(Object.entries(raw).filter(([, v]) => isRecord(v))) : {}
  } catch {
    return {}
  }
}

/** Each part improves on its own: the furthest wave, best score and longest time ever. */
export const improveSurvival = (old: SurvivalRecord | undefined, now: SurvivalRecord): SurvivalRecord =>
  old ? { wave: Math.max(old.wave, now.wave), score: Math.max(old.score, now.score), time: Math.max(old.time, now.time), ...whoSet(now.score > old.score ? now : old) } : now

/** Saves a run; returns the best before it (undefined the first time). */
export const saveSurvivalRecord = (key: string, now: SurvivalRecord): SurvivalRecord | undefined => {
  const records = loadSurvivalRecords()
  const old = records[key]
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...records, [key]: improveSurvival(old, now) }))
  } catch {
    // Private mode: no records.
  }
  return old
}
