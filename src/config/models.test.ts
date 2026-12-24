import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ClipRef } from '../sim/animation'
import { DEFAULT_CONFIG, type ModelRef } from './defaults'
import { gltfModelUrls } from './models'

const PUBLIC = join(__dirname, '../../public')

/** The clip and material names in a .glb shipped with the game (its JSON chunk). */
const glbNames = (url: string) => {
  const file = readFileSync(join(PUBLIC, url))
  const json = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as Record<'animations' | 'materials', { name: string }[]>
  return { clips: json.animations.map((a) => a.name), materials: json.materials.map((m) => m.name), bytes: file.length }
}

const nameOf = (ref: ClipRef) => (typeof ref === 'string' ? ref : ref.name)

describe('gltfModelUrls', () => {
  it('lists each glTF once', () => {
    const urls = gltfModelUrls(DEFAULT_CONFIG)
    expect(urls).toContain('/models/robot-expressive.glb')
    expect(new Set(urls).size).toBe(urls.length)
  })

  it('leaves out procedural models', () => {
    const config = structuredClone(DEFAULT_CONFIG)
    config.player.model = { kind: 'procedural', offset: [0, 0, 0] }
    for (const f of Object.values(config.fighters)) delete f.model
    for (const t of Object.values(config.enemyTypes)) t.model = { kind: 'procedural', offset: [0, 0, 0] }
    expect(gltfModelUrls(config)).toEqual([])
  })
})

describe('the default fighters', () => {
  const models: [string, ModelRef][] = [
    ['player', DEFAULT_CONFIG.player.model],
    ...Object.entries(DEFAULT_CONFIG.fighters).flatMap(([id, f]): [string, ModelRef][] => (f.model ? [[id, f.model]] : [])),
    ...Object.entries(DEFAULT_CONFIG.enemyTypes).map(([id, t]): [string, ModelRef] => [id, t.model]),
  ]

  it.each(models)('%s: every clip and tinted material is in its model file', (_, model) => {
    if (model.kind !== 'gltf') return
    const { clips, materials } = glbNames(model.url)
    const used = [...Object.values(model.clips), ...Object.values(model.moveClips ?? {})].map(nameOf)
    expect(used.filter((c) => !clips.includes(c))).toEqual([])
    expect(model.tintMaterials.filter((m) => !materials.includes(m))).toEqual([])
  })

  it('loads no more than 5 MB of models', () => {
    const bytes = gltfModelUrls(DEFAULT_CONFIG).reduce((n, url) => n + glbNames(url).bytes, 0)
    expect(bytes).toBeLessThan(5 * 1024 * 1024)
  })
})
