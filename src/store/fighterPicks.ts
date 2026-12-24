// The fighter each player picked last, kept in this browser.

import type { FighterId, FighterPicks } from '../sim/fighters'

const KEY = 'fight-forge.fighters.v1'

export const loadFighterPicks = (): FighterPicks => {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => v === null || typeof v === 'string'))
  } catch {
    return {}
  }
}

export const saveFighterPick = (slot: number, id: FighterId): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loadFighterPicks(), [slot]: id }))
  } catch {
    // Private mode: the pick isn't remembered.
  }
}
