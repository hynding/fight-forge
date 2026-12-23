import { useRef } from 'react'
import { useGameStore } from '../store/gameStore'
import { getConfig } from '../content/active'
import { SYSTEM_ORDER } from '../sim/loop'
import { useSimLoop, useSimSystem } from '../sim/simContext'

/** The combo clock: a player's combo ends (and pays) when no hit lands within `scoring.combo.window`. */
export const StyleSystem = () => {
  const loop = useSimLoop()
  // The last hit count seen for each player, and when it changed.
  const seen = useRef(new Map<number, { hits: number; at: number }>())
  useSimSystem('style', SYSTEM_ORDER.style, () => {
    const store = useGameStore.getState()
    for (const p of store.players) {
      const last = seen.current.get(p.slot)
      if (!last || last.hits !== p.combo.hits) seen.current.set(p.slot, { hits: p.combo.hits, at: loop.time })
      else if (p.combo.hits > 0 && loop.time - last.at >= getConfig().scoring.combo.window) store.endCombo(p.slot)
    }
  })
  return null
}
