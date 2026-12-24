import { contentKey } from '../content/library'
import { saveSurvivalRecord, survivalKey, type SurvivalRecord } from '../score/survival'
import { fighterNames, useGameStore } from '../store/gameStore'

/** The survival run being played, if there is one and its first wave has come. */
export const survivalRun = (): SurvivalRecord | null => {
  const s = useGameStore.getState()
  const at = s.levelProgress.survival
  return s.survival && at && at.wave > 0 ? { wave: at.wave, score: s.score, time: at.time, fighter: fighterNames(s) } : null
}

/** Saves the run being played against this browser's best; returns the best before it. */
export const saveSurvivalRun = (): SurvivalRecord | undefined => {
  const run = survivalRun()
  return run ? saveSurvivalRecord(survivalKey(contentKey(), useGameStore.getState().players.length), run) : undefined
}
