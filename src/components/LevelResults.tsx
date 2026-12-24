import { useEffect, useRef, useState } from 'react'
import { fighterNames, useGameStore, type LevelResult } from '../store/gameStore'
import { getConfig, getLevels } from '../content/active'
import { contentKey } from '../content/library'
import { recordKey, saveRecord, type LevelRecord } from '../score/records'
import { formatTime } from '../utils/format'
import type { Grade } from '../sim/style'

const GRADE_COLORS: Record<Grade, string> = { S: '#ffd700', A: '#66ff99', B: '#66ccff', C: '#dddddd', D: '#aa8877' }

const Part = ({ label, value, of }: { label: string; value: number; of: number }) => (
  <div style={{ fontSize: '13px', color: '#aaaaaa' }}>
    {label}
    <div style={{ width: '90px', height: '6px', marginTop: '4px', backgroundColor: '#333' }}>
      <div style={{ width: `${of > 0 ? (value / of) * 100 : 0}%`, height: '100%', backgroundColor: '#ffdd44' }} />
    </div>
  </div>
)

/**
 * The grade a level ends with, what it's made of, and how it compares with
 * this browser's best. Saves the result as it shows; the Forge's sandboxes
 * are graded but never saved.
 */
export const LevelResults = ({ result }: { result: LevelResult }) => {
  const [old, setOld] = useState<LevelRecord | null>(null)
  const [isNew, setIsNew] = useState(false)

  // Save each result once, even if the effect runs again.
  const saved = useRef<LevelResult | null>(null)
  useEffect(() => {
    if (saved.current === result) return
    saved.current = result
    const s = useGameStore.getState()
    const level = getLevels()[s.levelIndex]
    if (s.sandbox || !level || s.levelProgress.time === null) return
    const key = recordKey(contentKey(), level.id, s.players.length)
    const before = saveRecord(key, { score: result.score, grade: result.grade, time: s.levelProgress.time, fighter: fighterNames(s) })
    setOld(before ?? null)
    setIsNew(!before || result.score > before.score)
  }, [result])

  const g = getConfig().scoring.grade
  return (
    <div data-testid="level-grade" style={{ marginBottom: '20px' }}>
      <div style={{ fontSize: '84px', lineHeight: 1, fontWeight: 'bold', color: GRADE_COLORS[result.grade] }}>{result.grade}</div>
      <div style={{ display: 'flex', gap: '18px', justifyContent: 'center', margin: '14px 0' }}>
        <Part label="DEFENCE" value={result.defence} of={g.defence} />
        <Part label="STYLE" value={result.style} of={g.style} />
        <Part label="SPEED" value={result.speed} of={g.speed} />
      </div>
      <div style={{ fontSize: '15px' }}>
        LEVEL SCORE {result.score} · BEST COMBO {result.bestCombo}
        {result.noDamage > 0 && <span style={{ color: '#aaffbb' }}> · NO DAMAGE +{result.noDamage}</span>}
      </div>
      <div style={{ fontSize: '14px', marginTop: '8px', color: isNew ? '#ffd27a' : '#888888' }}>
        {isNew && 'NEW BEST! '}
        {old && `${isNew ? 'WAS' : 'BEST'} ${old.score} · ${old.grade} · ${formatTime(old.time)}${old.fighter ? ` · ${old.fighter}` : ''}`}
      </div>
    </div>
  )
}
