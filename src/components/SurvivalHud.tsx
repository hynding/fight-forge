import { useEffect, useRef, useState } from 'react'
import type { SurvivalRecord } from '../score/survival'
import { useGameStore } from '../store/gameStore'
import { formatTime } from '../utils/format'
import { saveSurvivalRun, survivalRun } from './saveSurvival'

/** Announces each wave as it starts, and the breather after it. */
export const SurvivalBanner = () => {
  const wave = useGameStore((s) => s.levelProgress.survival?.wave ?? null)
  const phase = useGameStore((s) => s.levelProgress.survival?.phase)
  // A boss has its own name card.
  const boss = useGameStore((s) => s.levelProgress.boss !== null)
  const over = useGameStore((s) => s.isGameOver)
  if (wave === null || boss || over) return null
  const resting = phase === 'breather'
  const text = !resting ? `WAVE ${wave}` : wave === 0 ? 'GET READY' : `WAVE ${wave} CLEAR`
  return (
    <div
      key={text}
      data-testid="survival-banner"
      style={{
        position: 'fixed',
        top: '32%',
        left: 0,
        right: 0,
        textAlign: 'center',
        fontSize: '52px',
        fontWeight: 'bold',
        letterSpacing: '6px',
        color: resting ? '#aaffbb' : '#ffdd44',
        textShadow: '0 0 12px #000',
        animation: 'ff-wave-banner 1.8s ease-out forwards',
      }}
    >
      {text}
      <style>{'@keyframes ff-wave-banner { 0% { opacity: 0; transform: scale(1.4); } 12%, 70% { opacity: 1; transform: none; } 100% { opacity: 0; } }'}</style>
    </div>
  )
}

/** How a survival run went, against this browser's best. Saves it as it shows. */
export const SurvivalResults = () => {
  const [run] = useState(survivalRun)
  const [old, setOld] = useState<SurvivalRecord | null>(null)
  const saved = useRef(false)
  useEffect(() => {
    if (saved.current) return
    saved.current = true
    setOld(saveSurvivalRun() ?? null)
  }, [])
  if (!run) return null
  const better = !old || run.wave > old.wave || run.score > old.score
  return (
    <div data-testid="survival-results" style={{ marginBottom: '20px' }}>
      <div style={{ fontSize: '16px', color: '#aaaaaa', letterSpacing: '3px' }}>WAVE REACHED</div>
      <div style={{ fontSize: '84px', lineHeight: 1.1, fontWeight: 'bold', color: '#ffdd44' }}>{run.wave}</div>
      <div style={{ fontSize: '15px' }}>SURVIVED {formatTime(run.time)}</div>
      <div style={{ fontSize: '14px', marginTop: '8px', color: better ? '#ffd27a' : '#888888' }}>
        {better && 'NEW BEST! '}
        {old && `${better ? 'WAS' : 'BEST'} WAVE ${old.wave} · ${old.score}${old.fighter ? ` (${old.fighter})` : ''}`}
      </div>
    </div>
  )
}
