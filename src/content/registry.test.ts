import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../config/defaults'
import { LEVELS } from '../config/levels'
import { defaultPack } from './defaultPack'
import { buildRegistry, formatErrors, parsePack, type ContentError, type ContentRegistry } from './registry'
import { SCHEMA_VERSION } from './schemas'

// Deep copy so tests can break a pack without touching the shared config.
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const base = (): Record<string, unknown> => clone(defaultPack()) as unknown as Record<string, unknown>

/** A minimal add-on pack: only metadata, plus whatever the test adds. */
const addon = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  schemaVersion: SCHEMA_VERSION,
  id: 'remix',
  name: 'Remix',
  version: '0.1.0',
  meta: { author: 'Tester', description: '', license: 'CC0-1.0' },
  ...extra,
})

const build = (...packs: unknown[]): ContentRegistry => {
  const r = buildRegistry(packs)
  if (!r.ok) throw new Error(formatErrors(r.errors))
  return r.value
}

const errorsOf = (...packs: unknown[]): ContentError[] => {
  const r = buildRegistry(packs)
  if (r.ok) throw new Error('expected the packs to be rejected')
  return r.errors
}

const paths = (errors: ContentError[]) => errors.map((e) => e.path)

describe('default pack', () => {
  it('validates', () => {
    expect(parsePack(defaultPack()).ok).toBe(true)
  })

  it('survives a JSON round trip', () => {
    expect(buildRegistry([JSON.parse(JSON.stringify(defaultPack()))]).ok).toBe(true)
  })

  it('turns back into exactly the runtime config and levels', () => {
    const { config, levels } = build(defaultPack()).toGameConfig()
    expect(config).toEqual(DEFAULT_CONFIG)
    expect(levels).toEqual(LEVELS)
  })
})

describe('registry lookups', () => {
  const reg = build(defaultPack())

  it('resolves kind:id references', () => {
    expect(reg.get('move:jab')).toEqual(DEFAULT_CONFIG.moves.jab)
    expect(reg.get('enemyType:HEAVY')?.ai).toBe('tank')
    expect(reg.get('ai:flanker')?.approach).toBe('behind')
    expect(reg.get('pickup:coin')?.effect).toBe('score')
    expect(reg.get('level:level-2')?.name).toBe(LEVELS[1].name)
  })

  it('returns undefined for unknown ids, and resolve throws', () => {
    expect(reg.get('move:nope')).toBeUndefined()
    expect(reg.get('move:toString')).toBeUndefined()
    expect(() => reg.resolve('move:nope')).toThrow('unknown move:nope')
  })

  it('lists ids per kind, levels in play order', () => {
    expect(reg.ids('move')).toContain('uppercut')
    expect(reg.ids('level')).toEqual(LEVELS.map((l) => l.id))
  })

  it('records which pack each definition came from', () => {
    expect(reg.originOf('move:jab')).toBe('default')
    expect(reg.originOf('settings:camera')).toBe('default')
  })
})

describe('layering packs', () => {
  it('lets a later pack override and add by id', () => {
    const jab = { ...clone(DEFAULT_CONFIG.moves.jab), damage: 99 }
    const level = { id: 'extra', name: 'Extra', theme: 'default', segments: [{ length: 20, triggers: [{ kind: 'goal', at: 18 }] }] }
    const reg = build(
      defaultPack(),
      addon({
        moves: { jab },
        enemyTypes: { BRUTE: { ...clone(DEFAULT_CONFIG.enemyTypes.HEAVY), maxHealth: 300 } },
        levels: [level],
        settings: { rules: { ...DEFAULT_CONFIG.rules, lives: 9 } },
      })
    )
    expect(reg.get('move:jab')?.damage).toBe(99)
    expect(reg.originOf('move:jab')).toBe('remix')
    expect(reg.get('move:hook')).toEqual(DEFAULT_CONFIG.moves.hook)
    expect(reg.get('enemyType:BRUTE')?.maxHealth).toBe(300)
    expect(reg.settings.rules.lives).toBe(9)
    expect(reg.settings.camera).toEqual(DEFAULT_CONFIG.camera)
    expect(reg.ids('level')).toEqual([...LEVELS.map((l) => l.id), 'extra'])
  })

  it('replaces a level with the same id in place', () => {
    const renamed = { ...clone(LEVELS[0]), name: 'Renamed' }
    const reg = build(defaultPack(), addon({ levels: [renamed] }))
    expect(reg.levels[0].name).toBe('Renamed')
    expect(reg.levels).toHaveLength(LEVELS.length)
  })

  it('lets an add-on reference definitions from the base pack', () => {
    const level = {
      id: 'arena',
      name: 'Arena',
      theme: 'default',
      segments: [
        {
          length: 30,
          triggers: [
            { kind: 'wave', at: 5, lock: true, waves: [{ enemies: [{ type: 'HEAVY', from: 'right' }] }] },
            { kind: 'goal', at: 28 },
          ],
          items: [{ at: 10, pickup: 'feast' }],
        },
      ],
    }
    expect(buildRegistry([defaultPack(), addon({ levels: [level] })]).ok).toBe(true)
  })

  it('attributes a broken reference to the pack that made it', () => {
    const errors = errorsOf(defaultPack(), addon({ moves: { jab: { ...clone(DEFAULT_CONFIG.moves.jab), next: 'kick' } } }))
    expect(errors).toEqual([{ pack: 'remix', path: 'moves.jab.next', message: 'unknown move "kick"' }])
  })

  it('rejects loading the same pack twice', () => {
    expect(paths(errorsOf(defaultPack(), defaultPack()))).toEqual(['id'])
  })

  it('needs every settings section and a level from some pack', () => {
    const errors = errorsOf(addon())
    expect(paths(errors)).toContain('settings.camera')
    expect(paths(errors)).toContain('levels')
  })

  it('rejects an empty pack list', () => {
    expect(paths(errorsOf())).toEqual(['(packs)'])
  })
})

describe('bad packs: shape', () => {
  it('rejects things that are not packs', () => {
    expect(parsePack(null).ok).toBe(false)
    expect(parsePack('pack').ok).toBe(false)
    expect(parsePack([]).ok).toBe(false)
  })

  it('names the field and the problem', () => {
    const p = base()
    ;(p.moves as Record<string, { startup: unknown }>).jab.startup = -1
    const r = parsePack(p)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.errors).toHaveLength(1)
      expect(r.errors[0].pack).toBe('default')
      expect(r.errors[0].path).toBe('moves.jab.startup')
      expect(r.errors[0].message).toMatch(/greater than or equal to 0/)
    }
  })

  it('reports every problem, not just the first', () => {
    const p = base()
    const moves = p.moves as Record<string, Record<string, unknown>>
    moves.jab.damage = 'lots'
    moves.hook.active = 0
    ;(p.settings as Record<string, Record<string, unknown>>).rules.lives = 0
    expect(paths(errorsOf(p)).sort()).toEqual(['moves.hook.active', 'moves.jab.damage', 'settings.rules.lives'])
  })

  it('catches misspelled fields', () => {
    const p = base()
    ;(p.moves as Record<string, Record<string, unknown>>).jab.dammage = 8
    const errors = errorsOf(p)
    expect(paths(errors)).toEqual(['moves.jab'])
    expect(errors[0].message).toMatch(/dammage/)
  })

  it.each([
    ['schemaVersion', 99],
    ['version', '1.0'],
    ['id', '9lives'],
    ['id', 'has space'],
    ['name', ''],
  ])('rejects a bad %s (%j)', (field, value) => {
    expect(paths(errorsOf({ ...base(), [field]: value }))).toEqual([field])
  })

  it('rejects a bad id used as a record key', () => {
    const p = base()
    ;(p.moves as Record<string, unknown>)['bad id'] = clone(DEFAULT_CONFIG.moves.jab)
    expect(errorsOf(p).length).toBeGreaterThan(0)
  })

  it('rejects bad colours, fractions and vectors', () => {
    const p = base()
    const s = p.settings as Record<string, Record<string, unknown>>
    s.player.color = 'blue'
    s.player.spawnPosition = [0, 1]
    ;(p.enemyTypes as Record<string, Record<string, unknown>>).BASIC.drop = { pickup: 'coin', chance: 1.5 }
    expect(paths(errorsOf(p)).sort()).toEqual([
      'enemyTypes.BASIC.drop.chance',
      'settings.player.color',
      'settings.player.spawnPosition',
    ])
  })

  it('checks ranges that span two fields', () => {
    const p = base()
    const s = p.settings as Record<string, Record<string, unknown>>
    s.stage.depthBand = [3, -3]
    ;(s.enemy.patrol as Record<string, number>).minDistance = 20
    expect(paths(errorsOf(p)).sort()).toEqual(['settings.enemy.patrol', 'settings.stage.depthBand'])
  })

  it('needs exactly one of url or asset on a gltf model', () => {
    const p = base()
    const model = (p.settings as Record<string, Record<string, Record<string, unknown>>>).player.model
    delete model.url
    expect(paths(errorsOf(p))).toEqual(['settings.player.model'])
    model.url = '/a.glb'
    model.asset = 'robot'
    expect(paths(errorsOf(p))).toEqual(['settings.player.model'])
  })

  it('rejects an unknown model kind and an unknown fighter state in clips', () => {
    const p = base()
    const types = p.enemyTypes as Record<string, Record<string, Record<string, unknown>>>
    types.BASIC.model = { kind: 'sprite' }
    ;(types.FAST.model.clips as Record<string, string>).taunt = 'Wave'
    expect(paths(errorsOf(p)).sort()).toEqual(['enemyTypes.BASIC.model.kind', 'enemyTypes.FAST.model.clips.taunt'])
  })

  it("rejects a model's clip for an unknown move", () => {
    const p = base()
    const types = p.enemyTypes as Record<string, Record<string, Record<string, unknown>>>
    types.FAST.model.moveClips = { rushPunch: { name: 'Lunge', from: 0.2 }, nope: 'Wave' }
    expect(paths(errorsOf(p))).toEqual(['enemyTypes.FAST.model.moveClips.nope'])
  })

  it('checks level structure', () => {
    const p = base()
    const level = (p.levels as Record<string, unknown>[])[0] as { segments: Record<string, unknown>[] }
    const triggers = level.segments[0].triggers as Record<string, unknown>[]
    triggers.push({ kind: 'cutscene', at: 1 })
    triggers.push({ kind: 'wave', at: 1, waves: [] })
    triggers.push({ kind: 'wave', at: 1, waves: [{ enemies: [{ type: 'BASIC', from: 'placed' }] }] })
    expect(paths(errorsOf(p)).sort()).toEqual([
      'levels[0].segments[0].triggers[2].kind',
      'levels[0].segments[0].triggers[3].waves',
      'levels[0].segments[0].triggers[4].waves[0].enemies[0].x',
    ])
  })

  it('rejects a level with no segments', () => {
    const p = base()
    ;(p.levels as Record<string, unknown>[])[0].segments = []
    expect(paths(errorsOf(p))).toEqual(['levels[0].segments'])
  })

  it('checks asset entries', () => {
    const p = { ...base(), assets: [{ id: 'robot', kind: 'mesh', path: '' , hash: 'abc' }] }
    expect(paths(errorsOf(p)).sort()).toEqual(['assets[0].hash', 'assets[0].kind', 'assets[0].path'])
  })
})

describe('bad packs: references', () => {
  const moves = (p: Record<string, unknown>) => p.moves as Record<string, Record<string, unknown>>
  const settings = (p: Record<string, unknown>) => p.settings as Record<string, Record<string, unknown>>
  const types = (p: Record<string, unknown>) => p.enemyTypes as Record<string, Record<string, unknown>>

  it('checks the player and enemy moves', () => {
    const p = base()
    settings(p).player.moveset = [
      { action: 'attack', when: 'running', move: 'slide' },
      { action: 'attack', move: 'jabb' },
    ]
    settings(p).enemy.attackMove = 'bite'
    expect(errorsOf(p).map((e) => `${e.path}: ${e.message}`).sort()).toEqual([
      'settings.enemy.attackMove: unknown move "bite"',
      'settings.player.moveset[0].move: unknown move "slide"',
      'settings.player.moveset[1].move: unknown move "jabb"',
    ])
  })

  it('checks branch presses and chords', () => {
    const p = base()
    const moves = p.moves as Record<string, Record<string, unknown>>
    moves.jab.branches = { 'attack+jump': 'jab2', heavy: 'hook', dodge: 'nope' }
    settings(p).player.moveset = [{ action: ['attack', 'attack'], move: 'jab' }, ...DEFAULT_CONFIG.player.moveset]
    expect(errorsOf(p).map((e) => `${e.path}: ${e.message}`).sort()).toEqual([
      'moves.jab.branches.attack+jump: "attack+jump" isn\'t an action or a chord the player\'s moveset uses',
      'moves.jab.branches.dodge: unknown move "nope"',
      'settings.player.moveset[0].action: a chord needs different actions',
    ])
  })

  it('checks combo links and cancel windows', () => {
    const p = base()
    moves(p).hook.next = 'roundhouse'
    moves(p).jab.cancelFrom = 5
    moves(p).jab2.cancelFrom = 0.01
    expect(paths(errorsOf(p)).sort()).toEqual(['moves.hook.next', 'moves.jab.cancelFrom', 'moves.jab2.cancelFrom'])
  })

  it('rejects a move that is both air and lunge', () => {
    const p = base()
    moves(p).jumpKick.lunge = 3
    expect(paths(errorsOf(p))).toEqual(['moves.jumpKick'])
  })

  it('checks enemy archetypes, moves and drops', () => {
    const p = base()
    types(p).BASIC.ai = 'ninja'
    types(p).FAST.attackMove = 'teleport'
    types(p).HEAVY.drop = { pickup: 'gem', chance: 0.5 }
    expect(errorsOf(p).map((e) => `${e.path}: ${e.message}`).sort()).toEqual([
      'enemyTypes.BASIC.ai: unknown ai "ninja"',
      'enemyTypes.FAST.attackMove: unknown move "teleport"',
      'enemyTypes.HEAVY.drop.pickup: unknown pickup "gem"',
    ])
  })

  it('checks attack lists and boss phases', () => {
    const p = base()
    const boss = {
      title: 'BIG HARV',
      poise: { hits: 3, window: 2 },
      transition: { duration: 1, push: 6, radius: 3 },
      phases: [
        { below: 0.5, attacks: [{ move: 'slam', range: 'near' }], ai: 'ninja', taunt: 'growl' },
        { below: 0.6, summon: { enemies: [{ type: 'GHOST', from: 'right' }] } },
      ],
    }
    types(p).HEAVY.attacks = [{ move: 'jab', range: 'near' }, { move: 'charge', range: 'far', weight: 2, cooldown: 3 }]
    types(p).HEAVY.boss = boss
    expect(errorsOf(p).map((e) => `${e.path}: ${e.message}`).sort()).toEqual([
      'enemyTypes.HEAVY.attacks[1].move: unknown move "charge"',
      'enemyTypes.HEAVY.boss.phases[0].ai: unknown ai "ninja"',
      'enemyTypes.HEAVY.boss.phases[0].attacks[0].move: unknown move "slam"',
      'enemyTypes.HEAVY.boss.phases[0].taunt: unknown sound "growl"',
      'enemyTypes.HEAVY.boss.phases[1].below: must be below the previous phase\'s 0.5',
      'enemyTypes.HEAVY.boss.phases[1].summon.enemies[0].type: unknown enemyType "GHOST"',
    ])
  })

  it('checks boss triggers', () => {
    const p = base()
    const level = (p.levels as Record<string, unknown>[])[1] as { segments: { triggers: Record<string, unknown>[] }[] }
    const last = level.segments[level.segments.length - 1]
    last.triggers = last.triggers.map((t) => (t.kind === 'boss' ? { ...t, enemy: 'HEAVY', music: 'opera' } : t))
    const ti = last.triggers.findIndex((t) => t.kind === 'boss')
    level.segments[0].triggers.push({ kind: 'boss', at: 1, enemy: 'KRAKEN', from: 'right' })
    expect(errorsOf(p).map((e) => `${e.path}: ${e.message}`).sort()).toEqual([
      `levels.level-2.segments[0].triggers[${level.segments[0].triggers.length - 1}].enemy: unknown enemyType "KRAKEN"`,
      `levels.level-2.segments[${level.segments.length - 1}].triggers[${ti}].enemy: "HEAVY" isn't a boss (it has no boss block)`,
      `levels.level-2.segments[${level.segments.length - 1}].triggers[${ti}].music: unknown music "opera"`,
    ])
  })

  it('checks hazards and their triggers', () => {
    const p = base()
    const hazards = p.hazards as Record<string, Record<string, unknown>>
    hazards.truck.warnSound = 'yodel'
    const level = (p.levels as Record<string, unknown>[])[0] as { segments: { triggers: Record<string, unknown>[] }[] }
    level.segments[0].triggers = [{ kind: 'hazard', at: 1, hazard: 'meteor', every: 3 }]
    expect(errorsOf(p).map((e) => `${e.path}: ${e.message}`).sort()).toEqual([
      'hazards.truck.warnSound: unknown sound "yodel"',
      'levels.level-1.segments[0].triggers[0].hazard: unknown hazard "meteor"',
    ])
  })

  it('accepts a boss with attacks, phases and summons', () => {
    const p = base()
    types(p).HEAVY.attacks = [{ move: 'jab', range: 'near' }, { move: 'rushPunch', range: 'far', cooldown: 3 }]
    types(p).HEAVY.boss = {
      title: 'BIG HARV',
      subtitle: 'Dock foreman',
      poise: { hits: 3, window: 2 },
      transition: { duration: 1, push: 6, radius: 3 },
      phases: [
        { below: 0.6, speed: 3, summon: { enemies: [{ type: 'FAST', from: 'right' }] } },
        { below: 0.25, armor: 0.8, attacks: [{ move: 'shockwave', range: 'any' }] },
      ],
    }
    expect(build(p).enemyTypes.HEAVY.boss?.phases).toHaveLength(2)
  })

  it('catches a definition removed while still in use', () => {
    const p = base()
    delete (p.ai as Record<string, unknown>).tank
    delete (p.pickups as Record<string, unknown>).food
    const errors = paths(errorsOf(p))
    expect(errors).toContain('enemyTypes.HEAVY.ai')
    expect(errors).toContain('enemyTypes.HEAVY.drop.pickup')
    expect(errors.some((e) => e.startsWith('levels.') && e.endsWith('.pickup'))).toBe(true)
  })

  it('checks level spawns, items, trigger positions and goals', () => {
    const p = base()
    const level = {
      id: 'broken',
      name: 'Broken',
      theme: 'default',
      segments: [
        {
          length: 10,
          triggers: [{ kind: 'wave', at: 12, waves: [{ enemies: [{ type: 'DRAGON', from: 'right' }] }] }],
          items: [{ at: 11, pickup: 'cake' }],
        },
      ],
    }
    ;(p.levels as unknown[]).push(level)
    expect(errorsOf(p).map((e) => `${e.path}: ${e.message}`).sort()).toEqual([
      'levels.broken.segments[0].items[0].at: 11 is past the segment\'s length 10',
      'levels.broken.segments[0].items[0].pickup: unknown pickup "cake"',
      'levels.broken.segments[0].triggers[0].at: 12 is past the segment\'s length 10',
      'levels.broken.segments[0].triggers[0].waves[0].enemies[0].type: unknown enemyType "DRAGON"',
      'levels.broken: has no goal trigger (or boss that ends it), so it can never be completed',
    ])
  })

  it('rejects duplicate level and asset ids inside one pack', () => {
    const p = base()
    ;(p.levels as unknown[]).push(clone(LEVELS[0]))
    p.assets = [
      { id: 'a', kind: 'model', path: 'a.glb' },
      { id: 'a', kind: 'model', path: 'b.glb' },
    ]
    expect(paths(errorsOf(p)).sort()).toEqual(['assets[1].id', `levels[${LEVELS.length}].id`])
  })

  it('resolves model assets and checks their kind', () => {
    const asset = (kind: string) => [{ id: 'robot', kind, path: 'models/robot.glb' }]
    const withAssetModel = (kind: string) => {
      const p = base()
      const model = settings(p).player.model as Record<string, unknown>
      delete model.url
      model.asset = 'robot'
      p.assets = asset(kind)
      return p
    }
    const reg = build(withAssetModel('model'))
    const player = reg.toGameConfig((a) => `blob:${a.path}`).config.player.model
    expect(player.kind === 'gltf' && player.url).toBe('blob:models/robot.glb')

    expect(errorsOf(withAssetModel('audio'))[0].message).toBe('asset "robot" is a audio, not a model')
    const missing = withAssetModel('model')
    missing.assets = []
    expect(paths(errorsOf(missing))).toEqual(['settings.player.model.asset'])
  })

  it('checks the cover image', () => {
    const p = base()
    ;(p.meta as Record<string, unknown>).cover = 'cover'
    expect(paths(errorsOf(p))).toEqual(['meta.cover'])
    p.assets = [{ id: 'cover', kind: 'texture', path: 'cover.png' }]
    expect(buildRegistry([p]).ok).toBe(true)
  })
})

describe('formatErrors', () => {
  it('prints one line per error with the pack and path', () => {
    expect(
      formatErrors([
        { pack: 'remix', path: 'moves.jab.next', message: 'unknown move "kick"' },
        { path: 'levels', message: 'no loaded pack defines a level' },
      ])
    ).toBe('[remix] moves.jab.next: unknown move "kick"\nlevels: no loaded pack defines a level')
  })
})

describe('schema version 1 packs', () => {
  const v1 = (settings: Record<string, unknown>) => ({ ...addon({ settings }), schemaVersion: 1 })
  const rulesV1: Record<string, unknown> = { ...DEFAULT_CONFIG.rules }
  for (const key of ['maxSimultaneousAttackers', 'friendlyFire', 'difficulty']) delete rulesV1[key]
  const enemyV1 = { ...DEFAULT_CONFIG.enemy, maxSimultaneousAttackers: 3 }

  it('move the attacker limit from enemy to rules and get the new rules defaults', () => {
    const reg = build(defaultPack(), v1({ enemy: enemyV1, rules: { ...rulesV1, lives: 5 } }))
    expect(reg.settings.rules).toEqual({
      ...rulesV1,
      lives: 5,
      maxSimultaneousAttackers: 3,
      friendlyFire: false,
      difficulty: { damageTaken: 1, enemyHealth: 1 },
    })
    expect(reg.settings.enemy).toEqual(DEFAULT_CONFIG.enemy)
  })

  it('still load when they only override enemy (the limit then comes from the base rules)', () => {
    const reg = build(defaultPack(), v1({ enemy: enemyV1 }))
    expect(reg.settings.rules).toEqual(DEFAULT_CONFIG.rules)
  })

  it('inherit the base key bindings', () => {
    expect(build(defaultPack(), v1({ rules: rulesV1 })).settings.input).toEqual(DEFAULT_CONFIG.input)
  })
})

describe('key bindings', () => {
  const withBindings = (b: Record<string, string[]>, device: 'keyboard' | 'mouse' | 'gamepad' = 'keyboard') => {
    const all = DEFAULT_CONFIG.input.bindings
    return addon({ settings: { input: { ...DEFAULT_CONFIG.input, bindings: { ...all, [device]: { ...all[device], ...b } } } } })
  }

  it('lets a pack rebind keys', () => {
    expect(build(defaultPack(), withBindings({ attack: ['z'] })).settings.input.bindings.keyboard.attack).toEqual(['z'])
  })

  it('rejects an input bound to two actions on one device', () => {
    expect(errorsOf(defaultPack(), withBindings({ block: ['j'] }))).toEqual([
      { pack: 'remix', path: 'settings.input.bindings.keyboard', message: '"j" is bound to both attack and block' },
    ])
    expect(errorsOf(defaultPack(), withBindings({ jump: ['x'] }, 'gamepad'))).toEqual([
      { pack: 'remix', path: 'settings.input.bindings.gamepad', message: '"x" is bound to both jump and attack' },
    ])
  })

  it('lets the same name mean different inputs on different devices', () => {
    // "left" is a mouse button, a d-pad direction and an action.
    const reg = build(defaultPack(), withBindings({ attack: [], jump: ['left'] }, 'mouse'))
    expect(reg.settings.input.bindings.mouse.jump).toEqual(['left'])
    expect(reg.settings.input.bindings.gamepad.left).toContain('left')
  })

  it('needs keys for moving, attacking and pausing, and pad buttons for moving and pausing', () => {
    expect(paths(errorsOf(defaultPack(), withBindings({ attack: [] })))).toEqual(['settings.input.bindings.keyboard.attack'])
    expect(paths(errorsOf(defaultPack(), withBindings({ pause: [] }, 'gamepad')))).toEqual(['settings.input.bindings.gamepad.pause'])
    // The mouse is optional.
    expect(build(defaultPack(), withBindings({ attack: [], block: [] }, 'mouse')).settings.input.bindings.mouse.attack).toEqual([])
  })

  it('needs lowercase keys, real buttons and every action listed', () => {
    const bad = withBindings({ attack: ['J'] })
    delete ((bad.settings as Record<string, Record<string, Record<string, Record<string, unknown>>>>).input.bindings.keyboard).hitboxes
    expect(paths(errorsOf(defaultPack(), bad)).sort()).toEqual(['settings.input.bindings.keyboard.attack[0]', 'settings.input.bindings.keyboard.hitboxes'])
    expect(paths(errorsOf(defaultPack(), withBindings({ attack: ['thumb'] }, 'mouse')))).toEqual(['settings.input.bindings.mouse.attack[0]'])
    expect(paths(errorsOf(defaultPack(), withBindings({ attack: ['b7', 'axis2-', 'paddle'] }, 'gamepad')))).toEqual([
      'settings.input.bindings.gamepad.attack[2]',
    ])
  })

  it('checks player 2\'s keyboard map', () => {
    const with2 = (k2: Record<string, string[]>) =>
      addon({ settings: { input: { ...DEFAULT_CONFIG.input, keyboard2: { ...DEFAULT_CONFIG.input.keyboard2, ...k2 } } } })
    expect(build(defaultPack(), with2({ attack: ['m'] })).settings.input.keyboard2.attack).toEqual(['m'])
    expect(errorsOf(defaultPack(), with2({ block: ['1'] })).map((e) => e.message)).toEqual(['"1" is bound to both attack and block'])
    expect(paths(errorsOf(defaultPack(), with2({ pause: [] })))).toEqual(['settings.input.keyboard2.pause'])
    // Player 1 would have no attack key left while player 2 is on the keyboard.
    expect(errorsOf(defaultPack(), with2({ attack: ['j'] })).map((e) => `${e.path}: ${e.message}`)).toEqual([
      'settings.input.keyboard2.attack: takes every key player 1 has for attack',
    ])
  })

  it('gives a v12 pack\'s input player 2\'s keyboard map', () => {
    const { keyboard2: _k, ...input } = DEFAULT_CONFIG.input
    void _k
    const old = { ...addon({ settings: { input } }), schemaVersion: 12 }
    expect(build(defaultPack(), old).settings.input.keyboard2).toEqual(DEFAULT_CONFIG.input.keyboard2)
  })

  it('moves a v3 pack\'s key map into the keyboard, adding mouse and gamepad defaults', () => {
    const keyboard = { ...DEFAULT_CONFIG.input.bindings.keyboard, attack: ['z'] }
    const old = { ...addon({ settings: { input: { bindings: keyboard } } }), schemaVersion: 3 }
    const reg = build(defaultPack(), old)
    expect(reg.settings.input.bindings).toEqual({ ...DEFAULT_CONFIG.input.bindings, keyboard })
    expect(reg.settings.input.analog).toEqual(DEFAULT_CONFIG.input.analog)
  })

  it('turns a v5 pack\'s three attack slots into a moveset that plays the same', () => {
    const { moveset: _m, ...rest } = DEFAULT_CONFIG.player
    void _m
    const old = { ...addon({ settings: { player: { ...rest, lightAttack: 'hook', jumpAttack: 'jumpKick', dashAttack: 'dashPunch' } } }), schemaVersion: 5 }
    expect(build(defaultPack(), old).settings.player.moveset).toEqual([
      { action: 'attack', when: 'air', move: 'jumpKick' },
      { action: 'attack', when: 'running', move: 'dashPunch' },
      { action: 'attack', move: 'hook' },
    ])
  })

  it('gives a v6 pack heavy, special and run inputs it doesn\'t already use, the action settings and the meter', () => {
    const { heavy: _h, special: _s, run: _r, ...keyboard } = { ...DEFAULT_CONFIG.input.bindings.keyboard, dodge: ['l'] }
    void [_h, _s, _r]
    const strip = (b: Record<string, string[]>) => Object.fromEntries(Object.entries(b).filter(([a]) => !['heavy', 'special', 'run'].includes(a)))
    const { actions: _a, ...input } = DEFAULT_CONFIG.input
    void _a
    const { meter: _m, ...rules } = DEFAULT_CONFIG.rules
    void _m
    const bindings = { keyboard, mouse: strip(DEFAULT_CONFIG.input.bindings.mouse), gamepad: strip(DEFAULT_CONFIG.input.bindings.gamepad) }
    const old = { ...addon({ settings: { input: { ...input, bindings }, rules } }), schemaVersion: 6 }
    const reg = build(defaultPack(), old)
    // L was taken by dodge, so heavy gets nothing on the keyboard.
    expect(reg.settings.input.bindings.keyboard).toMatchObject({ dodge: ['l'], heavy: [], special: ['i'], run: ['q'] })
    expect(reg.settings.input.bindings.gamepad).toMatchObject({ heavy: ['y'], special: ['b'], run: ['ls'] })
    expect(reg.settings.input.actions).toEqual(DEFAULT_CONFIG.input.actions)
    expect(reg.settings.rules.meter).toEqual(DEFAULT_CONFIG.rules.meter)
  })

  it('gives a v7 pack grab inputs it doesn\'t already use, contact grabs and grab tuning', () => {
    const strip = (b: Record<string, string[]>) => Object.fromEntries(Object.entries(b).filter(([a]) => a !== 'grab'))
    const { grab: _g, ...actions } = DEFAULT_CONFIG.input.actions
    const { grab: _t, ...tuning } = DEFAULT_CONFIG.actions
    void [_g, _t]
    const b = DEFAULT_CONFIG.input.bindings
    const bindings = { keyboard: { ...strip(b.keyboard), heavy: ['o'] }, mouse: strip(b.mouse), gamepad: strip(b.gamepad) }
    const old = { ...addon({ settings: { input: { ...DEFAULT_CONFIG.input, actions, bindings }, actions: tuning } }), schemaVersion: 7 }
    const reg = build(defaultPack(), old)
    // O was taken by heavy, so grab gets nothing on the keyboard.
    expect(reg.settings.input.bindings.keyboard).toMatchObject({ heavy: ['o'], grab: [] })
    expect(reg.settings.input.bindings.gamepad.grab).toEqual(['rs'])
    expect(reg.settings.input.actions.grab).toEqual({ enabled: true, trigger: 'contact' })
    expect(reg.settings.actions.grab).toEqual(DEFAULT_CONFIG.actions.grab)
  })

  it('loads a v8 pack unchanged (bosses only add optional fields)', () => {
    const old = { ...addon({ enemyTypes: { BRUTE: clone(DEFAULT_CONFIG.enemyTypes.HEAVY) } }), schemaVersion: 8 }
    expect(build(defaultPack(), old).enemyTypes.BRUTE).toEqual(DEFAULT_CONFIG.enemyTypes.HEAVY)
  })

  it('gives a v9 pack\'s feel settings the boss KO', () => {
    const { bossKo: _b, ...feel } = DEFAULT_CONFIG.feel
    void _b
    const old = { ...addon({ settings: { feel } }), schemaVersion: 9 }
    expect(build(defaultPack(), old).settings.feel.bossKo).toEqual(DEFAULT_CONFIG.feel.bossKo)
  })

  it('gives a v13 pack\'s feel settings the knockout', () => {
    const { ko: _ko, ...feel } = DEFAULT_CONFIG.feel
    void _ko
    const old = { ...addon({ settings: { feel } }), schemaVersion: 13 }
    expect(build(defaultPack(), old).settings.feel.ko).toEqual(DEFAULT_CONFIG.feel.ko)
  })

  it('takes a v18 pack, and checks a fighter\'s moves and model', () => {
    expect(build(defaultPack(), { ...addon({}), schemaVersion: 18 }).ids('fighter')).toEqual(Object.keys(DEFAULT_CONFIG.fighters))
    const fighters = { zed: { name: 'ZED', moveset: [{ action: 'attack', move: 'nope' }], model: { ...(DEFAULT_CONFIG.player.model as object), url: undefined, asset: 'gone' } } }
    const result = buildRegistry([defaultPack(), addon({ fighters })])
    expect(result.ok ? [] : result.errors.map((e) => e.path)).toEqual(['fighters.zed.moveset[0].move', 'fighters.zed.model.asset'])
  })
  it('offers fighters only from the pack that brings the player, or later ones', () => {
    const offered = (...packs: unknown[]) => Object.keys(build(defaultPack(), ...packs).toGameConfig().config.fighters)
    const own = addon({ settings: { player: DEFAULT_CONFIG.player }, fighters: { zed: { name: 'ZED' } } })
    expect(offered(addon({ fighters: { zed: { name: 'ZED' } } }))).toEqual([...Object.keys(DEFAULT_CONFIG.fighters), 'zed'])
    expect(offered(own)).toEqual(['zed'])
  })
  it('gives a v17 pack the default survival, and checks what a pack\'s own names', () => {
    expect(build(defaultPack(), { ...addon({}), schemaVersion: 17 }).settings.survival).toEqual(DEFAULT_CONFIG.survival)
    const survival = {
      ...DEFAULT_CONFIG.survival,
      theme: 'nope',
      enemies: [{ type: 'GHOST', cost: 1, fromWave: 2 }],
      bosses: { every: 5, types: ['BASIC'], budget: 0.5 },
    }
    const result = buildRegistry([defaultPack(), addon({ settings: { survival } })])
    expect(result.ok ? [] : result.errors.map((e) => e.path)).toEqual([
      'settings.survival.theme',
      'settings.survival.enemies[0].type',
      'settings.survival.enemies',
      'settings.survival.bosses.types[0]',
    ])
  })
  it('gives a v14 pack\'s scoring combos and grades, keeping its own points', () => {
    const old = { ...addon({ settings: { scoring: { enemyKill: 7 } } }), schemaVersion: 14 }
    expect(build(defaultPack(), old).settings.scoring).toEqual({ ...DEFAULT_CONFIG.scoring, enemyKill: 7 })
  })

  it('loads a v10 pack unchanged (projectiles are new and optional)', () => {
    const old = { ...addon({ moves: { poke: clone(DEFAULT_CONFIG.moves.jab) } }), schemaVersion: 10 }
    expect(build(defaultPack(), old).moves.poke).toEqual(DEFAULT_CONFIG.moves.jab)
  })

  it('checks projectiles and the moves that fire them', () => {
    const moves = base().moves as Record<string, Record<string, unknown>>
    const knife = (base().projectiles as Record<string, object>).knife
    const errors = errorsOf(
      base(),
      addon({
        projectiles: { dart: { ...knife, hitSound: 'nope' } },
        moves: {
          toss: { ...moves.knifeThrow, projectile: { id: 'missing', from: [0.5, 0] } },
          both: { ...moves.throwForward, projectile: { id: 'dart', from: [0.5, 0] } },
        },
      })
    )
    expect(errors.map((e) => `${e.path}: ${e.message}`).sort()).toEqual([
      'moves.both: a move can\'t both "throw" a held enemy and fire a "projectile"',
      'moves.toss.projectile.id: unknown projectile "missing"',
      'projectiles.dart.hitSound: unknown sound "nope"',
    ])
  })

  it('loads a v11 pack unchanged (weapons are new and optional)', () => {
    const old = { ...addon({ pickups: { gem: { effect: 'score', amount: 1, color: '#ffffff', size: 0.2 } } }), schemaVersion: 11 }
    expect(build(defaultPack(), old).pickups.gem.effect).toBe('score')
  })

  it('checks weapons, weapon pickups, armed enemies and liftable props', () => {
    const b = base()
    const weapons = b.weapons as Record<string, Record<string, unknown>>
    const enemyTypes = b.enemyTypes as Record<string, Record<string, unknown>>
    const props = b.props as Record<string, Record<string, unknown>>
    const errors = errorsOf(
      b,
      addon({
        weapons: {
          club: { ...weapons.pipe, moveset: [{ action: 'attack', move: 'nope' }, { action: 'attack', when: 'grabbing', move: 'jab' }], throw: { move: 'jab' } },
          rock: { ...weapons.knife, throw: { move: 'missing' } },
        },
        pickups: {
          empty: { effect: 'weapon', amount: 0, color: '#ffffff', size: 0.2 },
          odd: { effect: 'heal', amount: 1, color: '#ffffff', size: 0.2, weapon: 'pipe' },
          ghost: { effect: 'weapon', amount: 0, color: '#ffffff', size: 0.2, weapon: 'ghost' },
        },
        enemyTypes: { ARMED: { ...enemyTypes.BASIC, weapon: 'sword' } },
        props: { rock: { ...props.crate, liftable: 'boulder' } },
      })
    )
    expect(errors.map((e) => `${e.path}: ${e.message}`).sort()).toEqual([
      'enemyTypes.ARMED.weapon: unknown weapon "sword"',
      'pickups.empty.weapon: a weapon pickup needs the weapon it puts on the floor',
      'pickups.ghost.weapon: unknown weapon "ghost"',
      'pickups.odd.weapon: only a pickup with effect "weapon" names a weapon',
      'props.rock.liftable: unknown weapon "boulder"',
      'weapons.club.moveset[0].move: unknown move "nope"',
      'weapons.club.moveset[1].when: a weapon\'s rows can\'t be for grabbing (the hands are full)',
      'weapons.club.throw.move: "jab" doesn\'t fire a projectile',
      'weapons.rock.throw.move: unknown move "missing"',
    ])
  })

  it('gives a v4 pack the analog and rumble defaults', () => {
    const { rumble: _r, ...feel } = DEFAULT_CONFIG.feel
    void _r
    const old = { ...addon({ settings: { input: { bindings: DEFAULT_CONFIG.input.bindings }, feel } }), schemaVersion: 4 }
    const reg = build(defaultPack(), old)
    expect(reg.settings.input.analog).toEqual(DEFAULT_CONFIG.input.analog)
    expect(reg.settings.feel.rumble).toEqual(DEFAULT_CONFIG.feel.rumble)
  })
})

describe('themes and props', () => {
  it('ships a theme for each default level', () => {
    const reg = build(defaultPack())
    expect(reg.ids('theme').sort()).toEqual(['default', 'docks', 'foundry', 'rooftop'])
    expect(reg.levels.map((l) => l.theme)).toEqual(['default', 'docks', 'foundry'])
    expect(reg.themes.default.sky).not.toBe(reg.themes.docks.sky)
    expect(reg.ids('prop')).toEqual(expect.arrayContaining(['crate', 'barrel', 'wall', 'platform']))
  })

  it('checks theme, prop and drop references', () => {
    const p = base()
    const level = (p.levels as Record<string, unknown>[])[0] as Record<string, unknown> & { segments: Record<string, unknown>[] }
    level.theme = 'moon'
    level.segments[0].props = [{ prop: 'piano', at: 3 }, { prop: 'crate', at: 999 }]
    ;(p.props as Record<string, Record<string, unknown>>).crate.breakable = { health: 5, drop: { pickup: 'gem', chance: 1 } }
    expect(errorsOf(p).map((e) => `${e.path}: ${e.message}`).sort()).toEqual([
      'levels.level-1.segments[0].props[0].prop: unknown prop "piano"',
      "levels.level-1.segments[0].props[1].at: 999 is past the segment's length 45",
      'levels.level-1.theme: unknown theme "moon"',
      'props.crate.breakable.drop.pickup: unknown pickup "gem"',
    ])
  })

  it('checks theme values', () => {
    const p = base()
    const t = (p.themes as Record<string, Record<string, unknown>>).docks
    t.fog = { color: '#ffffff', near: 50, far: 10 }
    ;(t.backdrop as Record<string, unknown>[])[0].parallax = 2
    expect(paths(errorsOf(p)).sort()).toEqual(['themes.docks.backdrop[0].parallax', 'themes.docks.fog'])
  })

  it('gives levels from older packs the default theme', () => {
    const old = { ...addon({ levels: [{ id: 'old', name: 'Old', segments: [{ length: 10, triggers: [{ kind: 'goal', at: 9 }] }] }] }), schemaVersion: 2 }
    expect(build(defaultPack(), old).get('level:old')?.theme).toBe('default')
  })
})

describe('audio content', () => {
  it('checks the sounds and music that moves, levels and settings name', () => {
    const errors = errorsOf(
      base(),
      addon({
        assets: [{ id: 'pic', kind: 'texture', path: 'p.png' }],
        settings: { audio: { hit: 'nope' } },
        moves: { jab: { ...(base().moves as Record<string, object>).jab, sound: 'missing' } },
        sounds: { pic: { kind: 'file', asset: 'pic', volume: 1 }, both: { kind: 'file', asset: 'pic', url: '/x.ogg', volume: 1 } },
        music: { tune: { kind: 'pattern', tempo: 100, volume: 0.5, tracks: [{ wave: 'sine', volume: 1, notes: 'A4 H9' }] } },
        levels: [{ ...(base().levels as object[])[0], id: 'extra', music: 'silence' }],
      })
    )
    expect(errors.map((e) => `${e.path}: ${e.message}`)).toEqual([
      'sounds.both: needs exactly one of "url" or "asset"',
      'music.tune.tracks[0].notes: use notes like C4, F#3 or Bb2, "." for a rest and "-" to hold, separated by spaces',
    ])
    const refs = errorsOf(
      base(),
      addon({
        assets: [{ id: 'pic', kind: 'texture', path: 'p.png' }],
        settings: { audio: { hit: 'nope' } },
        moves: { jab: { ...(base().moves as Record<string, object>).jab, sound: 'missing' } },
        sounds: { pic: { kind: 'file', asset: 'pic', volume: 1 } },
        levels: [{ ...(base().levels as object[])[0], id: 'extra', music: 'silence' }],
      })
    )
    expect(paths(refs).sort()).toEqual(['levels.extra.music', 'moves.jab.sound', 'settings.audio.hit', 'sounds.pic.asset'])
  })

  it('gives file sounds a URL and keeps synth sounds as they are', () => {
    const reg = build(base(), addon({ sounds: { tune: { kind: 'file', url: '/audio/t.ogg', volume: 0.5 } } }))
    const { config, levels } = reg.toGameConfig()
    expect(config.sounds.tune).toEqual({ kind: 'file', url: '/audio/t.ogg', volume: 0.5 })
    expect(config.sounds.punch.kind).toBe('synth')
    expect(levels[0].music).toBe('alley')
    expect(config.audio.hit).toBe('punch')
  })
})
