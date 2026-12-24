import { useEffect } from 'react'
import { useGameStore } from '../store/gameStore'
import type { InputManager } from '../input/InputManager'
import { getBindings } from '../content/bindings'
import { actionLabel } from '../sim/input'
import { saveSurvivalRun } from './saveSurvival'
import { VolumeControls } from './VolumeControls'

export const PauseMenu = ({ input }: { input: InputManager }) => {
  const isPaused = useGameStore((state) => state.isPaused)
  const inputDevice = useGameStore((state) => state.inputDevice)
  const padLabels = useGameStore((state) => state.padLabels)
  const togglePause = useGameStore((state) => state.togglePause)
  const inSandbox = useGameStore((state) => state.sandbox !== null)

  useEffect(
    () =>
      input.onPress((action) => {
        if (action === 'pause') togglePause()
      }),
    [input, togglePause]
  )

  const handleReturnToMenu = () => {
    togglePause()
    // A survival run counts however it ends.
    saveSurvivalRun()
    useGameStore.getState().quitRun()
  }

  const handleResume = () => {
    togglePause()
  }

  if (!isPaused) return null

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      width: '100vw',
      height: '100vh',
      backgroundColor: 'rgba(0, 0, 0, 0.8)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      color: 'white',
      fontFamily: 'monospace',
      userSelect: 'none',
      zIndex: 1000,
    }}>
      <h1 style={{
        fontSize: '48px',
        marginBottom: '40px',
        letterSpacing: '4px',
      }}>
        PAUSED
      </h1>

      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
      }}>
        <button
          onClick={handleResume}
          style={{
            padding: '15px 60px',
            fontSize: '18px',
            backgroundColor: '#4444ff',
            color: 'white',
            border: 'none',
            borderRadius: '5px',
            cursor: 'pointer',
            letterSpacing: '2px',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = '#6666ff'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = '#4444ff'
          }}
        >
          RESUME
        </button>

        {inSandbox && (
          <button
            onClick={() => useGameStore.getState().editPlaytest()}
            style={{
              padding: '15px 60px',
              fontSize: '18px',
              backgroundColor: 'transparent',
              color: '#ffd27a',
              border: '2px solid #ffd27a',
              borderRadius: '5px',
              cursor: 'pointer',
              letterSpacing: '2px',
            }}
          >
            ✎ EDIT IN FORGE
          </button>
        )}

        <button
          onClick={handleReturnToMenu}
          style={{
            padding: '15px 60px',
            fontSize: '18px',
            backgroundColor: 'transparent',
            color: '#888888',
            border: '2px solid #888888',
            borderRadius: '5px',
            cursor: 'pointer',
            letterSpacing: '2px',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = '#333333'
            e.currentTarget.style.color = 'white'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent'
            e.currentTarget.style.color = '#888888'
          }}
        >
          {inSandbox ? 'BACK TO FORGE' : 'MAIN MENU'}
        </button>
      </div>

      <div style={{ marginTop: '30px', width: '300px', fontSize: '13px', fontFamily: 'monospace' }}>
        <VolumeControls />
      </div>

      <div style={{
        position: 'absolute',
        bottom: '40px',
        fontSize: '14px',
        color: '#666666',
      }}>
        Press {inputDevice === 'gamepad' ? actionLabel(getBindings().gamepad, 'pause', 'gamepad', padLabels ?? 'xbox') : actionLabel(getBindings().keyboard, 'pause')} to resume
      </div>
    </div>
  )
}
