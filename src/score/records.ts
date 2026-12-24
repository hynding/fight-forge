// The best result for each level, kept in this browser. Levels are told apart
// by the exact set of packs being played (`contentKey`), so a retuned pack
// starts its own records, and one- and two-player results are separate.

import { GRADES, type Grade } from '../sim/style'

export interface LevelRecord {
  score: number
  grade: Grade
  /** Seconds. */
  time: number
  /** Who set the score ("WREN", "ACE + BRUNO"), if the pack names its fighters. */
  fighter?: string
}

export type Records = Readonly<Record<string, LevelRecord>>

const KEY = 'fight-forge.records.v1'

export const recordKey = (content: string, levelId: string, players: number): string => `${content}|${levelId}|${players}p`

const isRecord = (v: unknown): v is LevelRecord => {
  const r = v as Partial<LevelRecord> | null
  return !!r && typeof r === 'object' && Number.isFinite(r.score) && Number.isFinite(r.time) && GRADES.includes(r.grade as Grade)
}

/** Stored records, without anything broken. */
export const parseRecords = (raw: unknown): Records =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.fromEntries(Object.entries(raw).filter(([, v]) => isRecord(v))) : {}

/** The fighter part of a record, if it has one. */
export const whoSet = ({ fighter }: { fighter?: string }): { fighter?: string } => (typeof fighter === 'string' ? { fighter } : {})

/** Each part of a record improves on its own: the best score, grade and time ever. */
export const improve = (old: LevelRecord | undefined, now: LevelRecord): LevelRecord =>
  !old
    ? now
    : {
        score: Math.max(old.score, now.score),
        grade: GRADES.indexOf(now.grade) > GRADES.indexOf(old.grade) ? now.grade : old.grade,
        time: Math.min(old.time, now.time),
        // The name goes with the score.
        ...whoSet(now.score > old.score ? now : old),
      }

export const loadRecords = (): Records => {
  try {
    return parseRecords(JSON.parse(localStorage.getItem(KEY) ?? '{}'))
  } catch {
    return {}
  }
}

/** Saves a result; returns the best before it (undefined the first time). */
export const saveRecord = (key: string, now: LevelRecord): LevelRecord | undefined => {
  const records = loadRecords()
  const old = records[key]
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...records, [key]: improve(old, now) }))
  } catch {
    // Private mode: no records.
  }
  return old
}
