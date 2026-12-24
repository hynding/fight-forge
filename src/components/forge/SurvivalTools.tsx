import { useState } from 'react'
import { nodeValue, type TreeNode } from '../../forge/tree'
import type { WorkspacePack } from '../../forge/workspace'
import { buildWave, waveHealth, type SurvivalSettings } from '../../sim/survival'
import { settingsSchema } from '../../content/schemas'
import { sectionHeading, ui } from './ui'

const WAVES_SHOWN = 15

/** "3 × FAST, HEAVY" */
const summary = (types: string[]): string => {
  const counts = new Map<string, number>()
  for (const t of types) counts.set(t, (counts.get(t) ?? 0) + 1)
  return [...counts].map(([t, n]) => (n > 1 ? `${n} × ${t}` : t)).join(', ')
}

/**
 * The WAVES card: what the first waves of a survival run would be with these
 * settings. Every run is different, so 🎲 shows another.
 */
export const SurvivalTools = ({ pack, node }: { pack: WorkspacePack; node: TreeNode }) => {
  const [run, setRun] = useState(1)
  // Half-edited settings may not make sense yet.
  const parsed = settingsSchema.shape.survival.safeParse(nodeValue(pack.json, node))
  if (!parsed.success) return null
  const cfg: SurvivalSettings = parsed.data
  return (
    <div style={{ marginTop: '10px' }} data-testid="survival-tools">
      <div style={{ ...sectionHeading, display: 'flex', gap: '10px', alignItems: 'center' }}>
        WAVES
        <button style={ui.button} onClick={() => setRun(run + 1)} title="Every run is different: show another">
          🎲 Another run
        </button>
      </div>
      <table style={{ fontSize: '12px', borderSpacing: '10px 2px' }}>
        <tbody>
          {Array.from({ length: WAVES_SHOWN }, (_, i) => i + 1).map((n) => {
            const wave = buildWave(cfg, n, `forge-${run}`)
            const drops = cfg.drops.filter((d) => n % d.every === 0).map((d) => d.pickup)
            return (
              <tr key={n}>
                <td style={{ color: '#8890a8', textAlign: 'right' }}>{n}</td>
                <td>
                  {wave.boss && <span style={{ color: '#ffd27a' }}>👑 {wave.boss} </span>}
                  {summary(wave.enemies.map((e) => e.type))}
                  {wave.hazard && <span style={{ color: '#ffb347' }}> ⚠ {wave.hazard.hazard}</span>}
                </td>
                <td style={{ color: '#8890a8', whiteSpace: 'nowrap' }}>health × {waveHealth(cfg, n).toFixed(2)}</td>
                <td style={{ color: '#aaffbb' }}>{drops.length > 0 && `then ${drops.join(', ')}`}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
