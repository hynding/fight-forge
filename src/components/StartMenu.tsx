import { useState } from 'react'
import { useGameStore } from '../store/gameStore'
import { getConfig, getLevels } from '../content/active'
import { contentKey } from '../content/library'
import { formatTime } from '../utils/format'
import { loadRecords, recordKey, type LevelRecord } from '../score/records'
import { loadSurvivalRecords, survivalKey } from '../score/survival'
import { FighterSelect } from './FighterSelect'
import { PackPanel } from './PackPanel'
import { apiEnabled } from '../net/api'
import { ControlsPanel } from './ControlsPanel'
import { getBindings } from '../content/bindings'
import { deviceHelp, helpExtras } from '../sim/input'

/** A level's best result under its name, once it has one. */
const BestLine = ({ record }: { record: LevelRecord | undefined }) =>
  record ? (
    <div data-testid="level-best" style={{ marginTop: '6px', fontSize: '12px', color: '#ffd27a' }}>
      {record.grade} · {record.score} · {formatTime(record.time)}
      {record.fighter && <> · {record.fighter}</>}
    </div>
  ) : null

export const StartMenu = () => {
  const inputDevice = useGameStore((state) => state.inputDevice)
  const padLabels = useGameStore((state) => state.padLabels)
  const startRun = useGameStore((state) => state.startRun)
  const setGameScreen = useGameStore((state) => state.setGameScreen)
  // Re-render when packs change: the level list comes from the active content.
  useGameStore((state) => state.packs)
  const contentError = useGameStore((state) => state.contentError)
  const expectedPlayers = useGameStore((state) => state.expectedPlayers)
  const [isHovered, setIsHovered] = useState(false)
  // Re-render the controls line after a remap.
  const [, setControlsVersion] = useState(0)

  const records = loadRecords()
  const content = contentKey()
  const survivalBest = loadSurvivalRecords()[survivalKey(content, expectedPlayers)]

  // startRun goes to the loading screen, which advances to 'playing' when loaded.
  const handleStartGame = () => startRun(0)

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      width: '100vw',
      height: '100vh',
      background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      // Centred while it fits, scrolling when it doesn't.
      justifyContent: 'safe center',
      overflowY: 'auto',
      boxSizing: 'border-box',
      padding: '16px 0',
      color: 'white',
      fontFamily: 'monospace',
      userSelect: 'none',
    }}>
      {/* Title */}
      <div style={{
        marginBottom: '16px',
        textAlign: 'center',
      }}>
        <h1 style={{
          fontSize: '56px',
          fontWeight: 'bold',
          margin: 0,
          textShadow: '0 0 20px rgba(255, 68, 68, 0.5), 0 0 40px rgba(68, 68, 255, 0.3)',
          letterSpacing: '8px',
        }}>
          FIGHT FORGE
        </h1>
        <p style={{
          fontSize: '16px',
          margin: '6px 0 0',
          color: '#aaaaaa',
          letterSpacing: '4px',
        }}>
          A BRAWLER EXPERIENCE
        </p>
      </div>

      <PackPanel />
      <ControlsPanel onChange={() => setControlsVersion((v) => v + 1)} />

      {/* 1 or 2 players: who's expected (player 2 can drop in either way) */}
      <div role="radiogroup" aria-label="Players" style={{ display: 'flex', gap: '10px', marginBottom: '8px' }}>
        {[1, 2].map((n) => (
          <button
            key={n}
            role="radio"
            aria-checked={expectedPlayers === n}
            onClick={() => useGameStore.getState().setExpectedPlayers(n)}
            title={n === 2 ? 'Player 2 joins with a controller, or the second keyboard map' : 'Player 2 can still drop in'}
            style={{
              padding: '8px 18px',
              fontSize: '14px',
              fontFamily: 'monospace',
              letterSpacing: '3px',
              backgroundColor: expectedPlayers === n ? '#ff4444' : 'transparent',
              color: expectedPlayers === n ? 'white' : '#ff8888',
              border: '1px solid #ff4444',
              borderRadius: '6px',
              cursor: 'pointer',
            }}
          >
            {n} PLAYER{n === 2 ? 'S' : ''}
          </button>
        ))}
      </div>

      <FighterSelect players={expectedPlayers} />

      {/* Play Button */}
      <button
        onClick={handleStartGame}
        disabled={contentError !== null}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        style={{
          padding: '14px 60px',
          fontSize: '24px',
          flexShrink: 0,
          fontWeight: 'bold',
          backgroundColor: isHovered ? '#ff4444' : 'transparent',
          color: isHovered ? 'white' : '#ff4444',
          border: '3px solid #ff4444',
          borderRadius: '8px',
          cursor: 'pointer',
          letterSpacing: '4px',
          transition: 'all 0.3s ease',
          boxShadow: isHovered ? '0 0 30px rgba(255, 68, 68, 0.6)' : 'none',
          transform: isHovered ? 'scale(1.1)' : 'scale(1)',
        }}
      >
        START GAME
      </button>

      <div style={{ display: 'flex', gap: '12px', alignItems: 'stretch', justifyContent: 'center', flexWrap: 'wrap', marginTop: '12px' }}>
        {getConfig().survival.enabled && (
          <button
            onClick={() => useGameStore.getState().startSurvival()}
            disabled={contentError !== null}
            title="Endless waves: how long can you last?"
            style={{
                          padding: '10px 36px',
              fontSize: '16px',
              fontFamily: 'monospace',
              letterSpacing: '3px',
              backgroundColor: 'transparent',
              color: '#ffdd44',
              border: '2px solid #ffdd44',
              borderRadius: '6px',
              cursor: 'pointer',
            }}
          >
            SURVIVAL
            {survivalBest && (
              <div data-testid="survival-best" style={{ marginTop: '4px', fontSize: '12px', letterSpacing: 0 }}>
                BEST: WAVE {survivalBest.wave} · {survivalBest.score}
                {survivalBest.fighter && <> · {survivalBest.fighter}</>}
              </div>
            )}
          </button>
        )}

        <button
          onClick={() => setGameScreen('forge')}
          style={{
                      padding: '8px 24px',
            fontSize: '14px',
            fontFamily: 'monospace',
            letterSpacing: '3px',
            backgroundColor: 'transparent',
            color: '#ffd27a',
            border: '1px solid #ffd27a',
            borderRadius: '6px',
            cursor: 'pointer',
          }}
        >
          FORGE: MAKE A PACK
        </button>

        {apiEnabled() && (
          <button
            onClick={() => setGameScreen('gallery')}
            style={{
                          padding: '8px 24px',
              fontSize: '14px',
              fontFamily: 'monospace',
              letterSpacing: '3px',
              backgroundColor: 'transparent',
              color: '#9fd3ff',
              border: '1px solid #9fd3ff',
              borderRadius: '6px',
              cursor: 'pointer',
            }}
          >
            BROWSE PACKS
          </button>
        )}
      </div>

      {/* Level select */}
      <div style={{ marginTop: '16px', textAlign: 'center', position: 'relative', zIndex: 1 }}>
        <div style={{ fontSize: '14px', color: '#888888', letterSpacing: '3px', marginBottom: '12px' }}>
          LEVEL SELECT
        </div>
        <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
          {getLevels().map((level, i) => (
            <button
              key={level.id}
              onClick={() => startRun(i)}
              disabled={contentError !== null}
              style={{
                padding: '10px 18px',
                fontSize: '14px',
                fontFamily: 'monospace',
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                color: '#dddddd',
                border: '1px solid #555555',
                borderRadius: '6px',
                cursor: 'pointer',
              }}
            >
              {i + 1}. {level.name.toUpperCase()}
              <BestLine record={records[recordKey(content, level.id, expectedPlayers)]} />
            </button>
          ))}
        </div>
      </div>

      {/* Controls Info */}
      <div style={{
        marginTop: '16px',
        textAlign: 'center',
        fontSize: '13px',
        color: '#888888',
      }}>
        <div style={{ marginBottom: '4px' }}>
          <strong>CONTROLS:</strong>
        </div>
        <div>{deviceHelp(getBindings(), inputDevice, padLabels ?? 'xbox', false, helpExtras(getConfig().input.actions))}</div>
      </div>

      {/* Visual Effects */}
      <div style={{
        position: 'absolute',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        width: '600px',
        height: '600px',
        border: '2px solid rgba(255, 68, 68, 0.2)',
        borderRadius: '50%',
        pointerEvents: 'none',
        animation: 'pulse 3s infinite',
      }} />

      <style>
        {`
          @keyframes pulse {
            0%, 100% {
              transform: translate(-50%, -50%) scale(1);
              opacity: 0.3;
            }
            50% {
              transform: translate(-50%, -50%) scale(1.2);
              opacity: 0.1;
            }
          }
        `}
      </style>
    </div>
  )
}
