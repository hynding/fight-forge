import { useEffect, useState } from 'react'
import { playerState, useGameStore } from '../store/gameStore'

const BONUS_MS = 1300

/** A player's running hit count, and what it paid when it ended, on their side of the screen. */
export const ComboCounter = ({ slot }: { slot: number }) => {
  const hits = useGameStore((s) => playerState(s, slot)?.combo.hits ?? 0)
  const paid = useGameStore((s) => playerState(s, slot)?.comboPaid ?? null)
  const [shown, setShown] = useState<{ id: number; hits: number; points: number } | null>(null)

  useEffect(() => {
    if (!paid) return
    setShown(paid)
    const timer = setTimeout(() => setShown(null), BONUS_MS)
    return () => clearTimeout(timer)
  }, [paid])

  const side = slot === 1 ? { left: '28px' } : { right: '28px', textAlign: 'right' as const }
  return (
    <div data-testid={`combo-p${slot}`} style={{ position: 'fixed', top: '38%', ...side, textShadow: '0 0 6px #000, 0 2px 2px #000' }}>
      <style>{'@keyframes ff-combo-pop { from { transform: scale(1.5) } to { transform: scale(1) } }'}</style>
      {hits >= 2 ? (
        <div key={hits} style={{ animation: 'ff-combo-pop 0.12s ease-out', transformOrigin: slot === 1 ? 'left' : 'right' }}>
          <span style={{ fontSize: '48px', fontWeight: 'bold', color: hits >= 10 ? '#ff8844' : '#ffdd44' }}>{hits}</span>
          <span style={{ fontSize: '20px', marginLeft: '8px' }}>HITS</span>
        </div>
      ) : shown ? (
        <div style={{ color: '#aaffbb' }}>
          <div style={{ fontSize: '18px' }}>{shown.hits} HIT COMBO</div>
          <div style={{ fontSize: '28px', fontWeight: 'bold' }}>+{shown.points}</div>
        </div>
      ) : null}
    </div>
  )
}
