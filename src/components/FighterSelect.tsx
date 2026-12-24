import { Suspense, useMemo, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrthographicCamera } from '@react-three/drei'
import { getConfig } from '../content/active'
import { resolveClip } from '../sim/animation'
import { fighterIds, fighterPlayer, fighterRatings, pickFighter, type FighterId, type PlayerDef } from '../sim/fighters'
import { loadFighterPicks, saveFighterPick } from '../store/fighterPicks'
import { useGameStore } from '../store/gameStore'
import { PreviewFallback, PreviewGltf, PreviewHumanoid } from './forge/ModelPreview'

// One card's width and the height of the models' strip, in px; and px per metre.
const CARD = 132
const STRIP = 104
const ZOOM = 42
// Turned a little from facing the camera.
const POSE = [0, Math.PI + 0.45, 0] as const
const SLOT_COLORS: Record<number, string> = { 1: '#ff6666', 2: '#ffd27a' }

const Model = ({ def }: { def: PlayerDef }) => {
  const { model } = def
  // A stable clip, so picking somebody doesn't restart everyone's.
  const clip = useMemo(() => {
    if (model.kind !== 'gltf') return null
    const c = resolveClip('idle', model.clips, new Set(Object.values(model.clips).map((r) => (typeof r === 'string' ? r : r.name))))
    return c && { ...c, loop: true }
  }, [model])
  const box = <PreviewHumanoid color={def.color} scale={1} offset={model.kind === 'procedural' ? model.offset : [0, -0.35, 0]} />
  return model.kind === 'gltf' ? (
    <PreviewFallback fallback={box} resetKey={model.url}>
      <Suspense fallback={null}>
        <PreviewGltf model={model} color={def.color} scale={1} clip={clip} time={null} />
      </Suspense>
    </PreviewFallback>
  ) : (
    box
  )
}

const Bar = ({ label, value }: { label: string; value: number }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10px', color: '#aaaaaa' }}>
    <span style={{ width: '42px', textAlign: 'left' }}>{label}</span>
    <span style={{ flex: 1, height: '5px', backgroundColor: '#333333' }}>
      <span style={{ display: 'block', width: `${Math.round(value * 100)}%`, height: '100%', backgroundColor: '#ffdd44' }} />
    </span>
  </div>
)

/**
 * Who each player fights as: a card per fighter with its live model and its
 * power, speed and health against the others. With two players, the tabs say
 * whose pick it is. Hidden when the content has only one fighter.
 */
export const FighterSelect = ({ players }: { players: number }) => {
  // The fighters come from the active content.
  useGameStore((s) => s.packs)
  const config = getConfig()
  const [picks, setPicks] = useState(loadFighterPicks)
  const [turn, setTurn] = useState(1)
  const ratings = useMemo(() => fighterRatings(config), [config])
  const ids = fighterIds(config)
  if (ids.length < 2) return null

  const slot = players >= 2 ? turn : 1
  const first = pickFighter(config, 1, picks)
  const chosen: Record<number, FighterId> = { 1: first }
  if (players >= 2) chosen[2] = pickFighter(config, 2, picks, [first])
  const pick = (id: FighterId) => {
    saveFighterPick(slot, id)
    setPicks({ ...picks, [slot]: id })
    // Player 1 has picked: on to player 2.
    if (players >= 2 && slot === 1) setTurn(2)
  }
  const width = ids.length * CARD

  return (
    <div data-testid="fighter-select" style={{ marginBottom: '14px', maxWidth: '100%', flexShrink: 0 }}>
      {players >= 2 && (
        <div role="radiogroup" aria-label="Whose pick" style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginBottom: '6px' }}>
          {[1, 2].map((n) => (
            <button
              key={n}
              role="radio"
              aria-checked={slot === n}
              onClick={() => setTurn(n)}
              style={{
                padding: '3px 12px',
                fontFamily: 'monospace',
                fontSize: '12px',
                background: 'transparent',
                color: slot === n ? SLOT_COLORS[n] : '#888888',
                border: `1px solid ${slot === n ? SLOT_COLORS[n] : '#555555'}`,
                borderRadius: '4px',
                cursor: 'pointer',
              }}
            >
              PLAYER {n}: {fighterPlayer(config, chosen[n]).name ?? 'FIGHTER'}
            </button>
          ))}
        </div>
      )}
      <div style={{ overflowX: 'auto' }}>
        <div style={{ position: 'relative', width, margin: '0 auto' }}>
          <div style={{ position: 'absolute', top: 0, left: 0, width, height: STRIP, pointerEvents: 'none' }}>
            <Canvas dpr={[1, 2]} gl={{ alpha: true }}>
              <OrthographicCamera makeDefault position={[0, 0.3, 10]} zoom={ZOOM} />
              <ambientLight intensity={0.9} />
              <directionalLight position={[3, 5, 6]} intensity={1.6} />
              {ids.map((id, i) => (
                <group key={id ?? ''} position={[((i - (ids.length - 1) / 2) * CARD) / ZOOM, 0, 0]} rotation={[...POSE]}>
                  <Model def={fighterPlayer(config, id)} />
                </group>
              ))}
            </Canvas>
          </div>
          <div style={{ display: 'flex' }}>
            {ids.map((id) => {
              const def = fighterPlayer(config, id)
              const r = ratings.get(id)
              const by = Object.entries(chosen).filter(([, f]) => f === id).map(([n]) => Number(n))
              const selected = by.includes(slot)
              return (
                <button
                  key={id ?? ''}
                  aria-pressed={selected}
                  title={def.blurb}
                  onClick={() => pick(id)}
                  style={{
                    width: CARD - 8,
                    margin: '0 4px',
                    padding: `${STRIP}px 8px 8px`,
                    boxSizing: 'border-box',
                    position: 'relative',
                    fontFamily: 'monospace',
                    color: 'white',
                    backgroundColor: selected ? 'rgba(255, 255, 255, 0.1)' : 'rgba(255, 255, 255, 0.03)',
                    border: `2px solid ${by.length ? SLOT_COLORS[selected ? slot : by[0]] : '#444444'}`,
                    borderRadius: '8px',
                    cursor: 'pointer',
                  }}
                >
                  {players >= 2 && by.length > 0 && (
                    <span style={{ position: 'absolute', top: '4px', right: '6px', fontSize: '11px' }}>
                      {by.map((n) => (
                        <span key={n} style={{ color: SLOT_COLORS[n], marginLeft: '4px' }}>
                          P{n}
                        </span>
                      ))}
                    </span>
                  )}
                  <div style={{ fontSize: '15px', fontWeight: 'bold', letterSpacing: '2px', marginBottom: '4px' }}>{def.name ?? 'FIGHTER'}</div>
                  {r && (
                    <>
                      <Bar label="POWER" value={r.power} />
                      <Bar label="SPEED" value={r.speed} />
                      <Bar label="HEALTH" value={r.health} />
                    </>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </div>
      <div style={{ textAlign: 'center', fontSize: '12px', color: '#bbbbbb', marginTop: '6px', minHeight: '15px' }}>{fighterPlayer(config, chosen[slot]).blurb}</div>
    </div>
  )
}
