// Content schemas: the shape of a content pack, as zod schemas with the TS
// types derived from them. A pack is pure data (no code), so the same
// validation can run on load, in the editor, and later on upload.
//
// The definitions mirror the runtime types in `src/config/defaults.ts` and
// `src/sim/*` field for field; `typeChecks` at the bottom fails to compile if
// they drift apart. Times are seconds of game time, distances world units.

import { z } from 'zod'
import { DIRECTIONS, MOVESET_ACTIONS, SITUATIONS } from '../sim/moveset'
import { GAMEPAD_INPUTS, INPUT_ACTIONS, MOUSE_INPUTS, RAW_PAD_INPUT, type InputAction } from '../sim/input'

/** The pack format version this build reads. Bump it with a migration (M2.3). */
export const SCHEMA_VERSION = 19

// ---------------------------------------------------------------- primitives

/** Ids name definitions inside a pack: letters, digits, `_` and `-`, starting with a letter. */
export const idSchema = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_-]*$/, 'must start with a letter and use only letters, digits, _ and -')

const finite = z.number().finite()
const nonNegative = finite.min(0)
const positive = finite.positive()
/** A fraction from 0 to 1. */
const unit = finite.min(0).max(1)
const fraction = finite.min(0).max(1)
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a #rrggbb colour')
const vec3 = z.tuple([finite, finite, finite])
const halfExtents = z.tuple([positive, positive, positive])

// ------------------------------------------------------------------- assets

export const assetSchema = z
  .object({
    id: idSchema,
    kind: z.enum(['model', 'texture', 'audio']),
    /** Path inside the pack bundle. */
    path: z.string().min(1),
    /** Hex SHA-256 of the file, checked when a bundle loads (M2.3). */
    hash: z.string().regex(/^[0-9a-f]{64}$/, 'must be a hex SHA-256').optional(),
    bytes: z.number().int().nonnegative().optional(),
  })
  .strict()

// ------------------------------------------------------------ models, clips

export const fighterStateSchema = z.enum([
  'idle',
  'walk',
  'run',
  'jump',
  'attack',
  'block',
  'dodge',
  'hitstun',
  'knockdown',
  'getup',
  'grab',
  'held',
  'dead',
])

export const clipRefSchema = z.union([
  z.string().min(1),
  z.object({ name: z.string().min(1), speed: positive.optional(), from: nonNegative.optional() }).strict(),
])

export const clipMapSchema = z.record(fighterStateSchema, clipRefSchema)

export const modelRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('procedural'), offset: vec3 }).strict(),
  z
    .object({
      kind: z.literal('gltf'),
      /** A URL (files in `public/` are served from the site root)... */
      url: z.string().min(1).optional(),
      /** ...or a model asset of the pack. Exactly one of the two. */
      asset: idSchema.optional(),
      scale: positive,
      offset: vec3,
      rotationY: finite,
      tintMaterials: z.array(z.string()),
      clips: clipMapSchema,
      /** Move id to clip; wins over the move's own `clip`. */
      moveClips: z.record(idSchema, clipRefSchema).optional(),
      /** The bone a weapon in hand is held at (its length along the bone's Y). */
      weaponBone: z.string().min(1).optional(),
    })
    .strict(),
]).superRefine((m, ctx) => {
  if (m.kind === 'gltf' && (m.url === undefined) === (m.asset === undefined))
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'needs exactly one of "url" or "asset"' })
})

// -------------------------------------------------------------------- audio

const fileRef = {
  /** A URL (files in `public/` are served from the site root)... */
  url: z.string().min(1).optional(),
  /** ...or an audio asset of the pack. Exactly one of the two. */
  asset: idSchema.optional(),
}
const oneSource = (m: { kind: string; url?: string; asset?: string }, ctx: z.RefinementCtx) => {
  if (m.kind === 'file' && (m.url === undefined) === (m.asset === undefined))
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'needs exactly one of "url" or "asset"' })
}

export const SYNTH_WAVES = ['sine', 'square', 'sawtooth', 'triangle', 'noise'] as const

/** A sound effect: made on the fly by a tiny synth (no file needed), or an audio file. */
export const soundSchema = z
  .discriminatedUnion('kind', [
    z
      .object({
        kind: z.literal('synth'),
        wave: z.enum(SYNTH_WAVES),
        /** Pitch in Hz at the start... */
        freq: positive,
        /** ...sliding to this by the end. */
        freqEnd: positive.optional(),
        /** Seconds. */
        duration: positive,
        volume: fraction,
      })
      .strict(),
    z.object({ kind: z.literal('file'), ...fileRef, volume: fraction }).strict(),
  ])
  .superRefine(oneSource)

/** A note name like C4, F#3 or Bb2; "." is a rest and "-" holds the note before. */
const NOTE_TOKEN = /^(?:[A-Ga-g](?:#|b)?[0-8]|\.|-)$/
const notesSchema = z
  .string()
  .refine((s) => s.trim() !== '' && s.trim().split(/\s+/).every((t) => NOTE_TOKEN.test(t)), {
    message: 'use notes like C4, F#3 or Bb2, "." for a rest and "-" to hold, separated by spaces',
  })

/** Music: a looping step pattern played by the synth, or an audio file. */
export const musicSchema = z
  .discriminatedUnion('kind', [
    z
      .object({
        kind: z.literal('pattern'),
        /** Beats per minute; each note step is a quarter of a beat. */
        tempo: positive,
        volume: fraction,
        tracks: z
          .array(z.object({ wave: z.enum(['sine', 'square', 'sawtooth', 'triangle']), volume: fraction, notes: notesSchema }).strict())
          .min(1),
      })
      .strict(),
    z.object({ kind: z.literal('file'), ...fileRef, volume: fraction }).strict(),
  ])
  .superRefine(oneSource)

// -------------------------------------------------------------------- moves

export const hitboxSchema = z
  .object({ forward: finite, up: finite, halfX: positive, halfY: positive, halfZ: positive })
  .strict()

export const hitReactionSchema = z
  .object({
    hitstun: nonNegative,
    knockback: z.object({ x: finite, y: finite }).strict(),
    knockdown: z.boolean().optional(),
  })
  .strict()

export const moveSchema = z
  .object({
    startup: nonNegative,
    active: positive,
    recovery: nonNegative,
    damage: nonNegative,
    hitbox: hitboxSchema,
    reaction: hitReactionSchema,
    clip: clipRefSchema.optional(),
    air: z.boolean().optional(),
    lunge: nonNegative.optional(),
    /** Move id a buffered press chains into. */
    next: idSchema.optional(),
    /** Other presses (an action, or a chord like `attack+jump`) that cancel into another move. */
    branches: z.record(z.string(), idSchema).optional(),
    cancelFrom: nonNegative.optional(),
    /** Sound played when the move starts (a whoosh). */
    sound: idSchema.optional(),
    /** Sound played when it lands, instead of the audio settings' `hit`. */
    hitSound: idSchema.optional(),
    /** A throw: launches the held enemy as the active frames begin (only while grabbing). */
    throw: z
      .object({
        direction: z.enum(['forward', 'back']),
        speed: nonNegative,
        lift: nonNegative,
        damage: nonNegative,
        hitDamage: nonNegative,
      })
      .strict()
      .optional(),
    /** Fires a projectile as the active frames begin, from [forward, up] off the attacker's centre. */
    projectile: z.object({ id: idSchema, from: z.tuple([finite, finite]) }).strict().optional(),
  })
  .strict()

/** A hitbox with its own position and velocity, fired by a move's `projectile`. */
export const projectileSchema = z
  .object({
    shape: z.enum(['box', 'cylinder', 'sphere']),
    size: z.tuple([positive, positive, positive]),
    color,
    speed: nonNegative,
    lift: finite,
    gravity: nonNegative,
    hitbox: z.object({ halfX: positive, halfY: positive, halfZ: positive }).strict(),
    damage: nonNegative,
    reaction: hitReactionSchema,
    lifetime: positive,
    pierce: z.number().int().nonnegative().optional(),
    hitSound: idSchema.optional(),
    spin: finite.optional(),
  })
  .strict()

/** A sweep across the lane or a drop from above; see src/sim/hazards.ts. */
export const hazardSchema = z
  .object({
    kind: z.enum(['sweep', 'drop']),
    size: z.tuple([positive, positive, positive]),
    parts: z.array(
      z
        .object({
          shape: z.enum(['box', 'cylinder', 'sphere']),
          size: z.tuple([positive, positive, positive]),
          at: vec3,
          color,
          glow: z.boolean().optional(),
        })
        .strict()
    ),
    warning: positive,
    speed: positive,
    damage: nonNegative,
    reaction: hitReactionSchema,
    warnSound: idSchema.optional(),
    sound: idSchema.optional(),
    hitSound: idSchema.optional(),
  })
  .strict()

// ---------------------------------------------------- AI, pickups, enemies

export const aiBehaviorSchema = z
  .object({
    approach: z.enum(['beside', 'behind']),
    reach: positive,
    standOff: positive,
    attackFrom: z.enum(['any', 'behind']),
    /** How far in X a `far` attack (a charge) can start from; without it the type only attacks within `reach`. */
    farReach: positive.optional(),
  })
  .strict()

export const pickupSchema = z
  .object({
    effect: z.enum(['heal', 'score', 'weapon']),
    amount: nonNegative,
    color,
    size: positive,
    /** For `effect: "weapon"`: the weapon id it puts on the floor. */
    weapon: idSchema.optional(),
  })
  .strict()

export const dropSchema = z.object({ pickup: idSchema, chance: fraction }).strict()

export const spawnSchema = z
  .object({
    /** Enemy type id. */
    type: idSchema,
    from: z.enum(['right', 'left', 'placed']),
    x: finite.optional(),
    depth: fraction.optional(),
    delay: nonNegative.optional(),
  })
  .strict()
  .refine((s) => s.from !== 'placed' || s.x !== undefined, { message: 'a placed spawn needs "x"', path: ['x'] })

/** One of an enemy type's attacks: `near` within the archetype's reach, `far` beyond it (up to `farReach`), or `any`. */
export const attackSchema = z
  .object({
    move: idSchema,
    range: z.enum(['near', 'far', 'any']),
    weight: nonNegative.optional(),
    cooldown: nonNegative.optional(),
  })
  .strict()

/** A boss phase: starts below a health fraction and changes the fields it names. */
export const bossPhaseSchema = z
  .object({
    below: z.number().gt(0).lt(1),
    speed: nonNegative.optional(),
    aggression: nonNegative.optional(),
    armor: nonNegative.optional(),
    /** AI archetype id. */
    ai: idSchema.optional(),
    attacks: z.array(attackSchema).min(1).optional(),
    color: color.optional(),
    summon: z.object({ enemies: z.array(spawnSchema).min(1) }).strict().optional(),
    /** Sound id. */
    taunt: idSchema.optional(),
  })
  .strict()

export const bossSchema = z
  .object({
    title: z.string().min(1).max(40),
    subtitle: z.string().max(60).optional(),
    poise: z.object({ hits: z.number().int().min(0), window: positive }).strict(),
    transition: z.object({ duration: nonNegative, push: nonNegative, radius: nonNegative }).strict(),
    sharesTokens: z.boolean().optional(),
    phases: z.array(bossPhaseSchema),
  })
  .strict()

export const enemyTypeSchema = z
  .object({
    maxHealth: positive,
    scale: positive,
    speed: nonNegative,
    aggression: nonNegative,
    /** AI archetype id (`ai`). */
    ai: idSchema,
    /** Move id; defaults to `enemy.attackMove`. */
    attackMove: idSchema.optional(),
    /** Several attacks, chosen by range and weight; replaces `attackMove`. */
    attacks: z.array(attackSchema).min(1).optional(),
    armor: nonNegative.optional(),
    /** Makes the type a boss: phases, poise and its own attack slot. */
    boss: bossSchema.optional(),
    /** False: can't be grabbed (default true). */
    grabbable: z.boolean().optional(),
    drop: dropSchema.optional(),
    /** Weapon id it starts with: it fights with the weapon's moves and drops it when knocked down. */
    weapon: idSchema.optional(),
    color,
    model: modelRefSchema,
    colliderHalfExtents: halfExtents.optional(),
  })
  .strict()

// ----------------------------------------------------------------- settings

/** Tuning sections. A pack may leave sections out to inherit them from packs loaded before it. */
/** Every input action mapped to a list of one device's inputs. */
const actionMap = <T extends z.ZodTypeAny>(input: T) =>
  z.object(Object.fromEntries(INPUT_ACTIONS.map((a) => [a, z.array(input)])) as Record<InputAction, z.ZodArray<T>>).strict()

const movesetAction = z.enum(MOVESET_ACTIONS)

/** One moveset row: which press, in which situation and direction, starts which move. */
export const moveTriggerSchema = z
  .object({
    action: z.union([movesetAction, z.array(movesetAction).min(2).max(3)]),
    when: z.enum(SITUATIONS).optional(),
    direction: z.enum(DIRECTIONS).optional(),
    move: idSchema,
    cost: z.object({ health: z.number().int().min(1).optional(), cooldown: positive.optional(), meter: positive.optional() }).strict().optional(),
  })
  .strict()

/** An item fighters pick up and fight with. */
export const weaponSchema = z
  .object({
    name: z.string().min(1).max(40),
    kind: z.enum(['melee', 'heavy']),
    model: z.object({ shape: z.enum(['box', 'cylinder', 'sphere']), size: z.tuple([positive, positive, positive]), color }).strict(),
    hold: z.enum(['hand', 'overhead']),
    durability: z.number().int().positive().optional(),
    moveset: z.array(moveTriggerSchema),
    /** The grab button throws it with this move (it must fire a projectile). */
    throw: z.object({ move: idSchema, returns: z.boolean().optional() }).strict().optional(),
    walkFactor: positive.optional(),
  })
  .strict()

/** A keyboard map: action to lowercase `KeyboardEvent.key` values. */
const keyMap = actionMap(z.string().min(1).refine((k) => k === k.toLowerCase(), 'keys must be lowercase'))

export const propPlacementSchema = z
  .object({ prop: idSchema, at: nonNegative, depth: fraction.optional(), y: nonNegative.optional() })
  .strict()

/** A fighter to choose: what it changes about the `player` settings; see src/sim/fighters.ts. */
export const fighterSchema = z
  .object({
    name: z.string().min(1),
    blurb: z.string().optional(),
    model: modelRefSchema.optional(),
    color: color.optional(),
    colliderHalfExtents: halfExtents.optional(),
    maxHealth: positive.optional(),
    walkSpeed: nonNegative.optional(),
    jumpVelocity: nonNegative.optional(),
    moveset: z.array(moveTriggerSchema).min(1).optional(),
    grabHold: positive.optional(),
  })
  .strict()

/** What a run of hazards is made of, wherever it starts. */
const hazardRunFields = {
  hazard: idSchema,
  every: positive,
  delay: nonNegative.optional(),
  count: z.number().int().positive().optional(),
  from: z.enum(['right', 'left', 'both']).optional(),
  aim: z.enum(['anywhere', 'players']).optional(),
  depths: z.array(fraction).optional(),
}

export const settingsSchema = z
  .object({
    physics: z.object({ gravity: vec3 }).strict(),
    body: z
      .object({
        colliderHalfExtents: halfExtents,
        groundRayLength: positive,
        groundedMaxVelY: nonNegative,
        stopSpeed: nonNegative,
      })
      .strict(),
    player: z
      .object({
        /** The first fighter's name and a line about them, for the start menu. */
        name: z.string().min(1).optional(),
        blurb: z.string().optional(),
        maxHealth: positive,
        color,
        model: modelRefSchema,
        colliderHalfExtents: halfExtents.optional(),
        spawnPosition: vec3,
        walkSpeed: nonNegative,
        jumpVelocity: nonNegative,
        deceleration: fraction,
        linearDamping: nonNegative,
        moveset: z.array(moveTriggerSchema).min(1),
      })
      .strict(),
    enemy: z
      .object({
        aggroRange: nonNegative,
        depthTolerance: nonNegative,
        attackMove: idSchema,
        attackSlotDuration: positive,
        attackSlotRecovery: nonNegative,
        deceleration: fraction,
        minSpacing: nonNegative,
        crowdedThreshold: nonNegative,
        avoidanceWeight: fraction,
        circleSpeedFactor: nonNegative,
        linearDamping: nonNegative,
        patrol: z
          .object({
            retargetInterval: positive,
            minDistance: nonNegative,
            maxDistance: nonNegative,
            speedFactor: nonNegative,
            arriveDistance: positive,
          })
          .strict()
          .refine((p) => p.minDistance <= p.maxDistance, {
            message: 'minDistance must not exceed maxDistance',
          }),
      })
      .strict(),
    reactions: z
      .object({
        knockdownDuration: nonNegative,
        getupDuration: nonNegative,
        getupInvulnerability: nonNegative,
        knockbackFriction: fraction,
      })
      .strict(),
    actions: z
      .object({
        run: z.object({ speedFactor: positive, doubleTapWindow: positive }).strict(),
        block: z.object({ damageFactor: fraction, blockstun: nonNegative, knockbackFactor: nonNegative }).strict(),
        dodge: z.object({ duration: positive, speed: nonNegative, cooldown: nonNegative }).strict(),
        grab: z
          .object({
            range: nonNegative,
            depthTolerance: nonNegative,
            contactTime: nonNegative,
            holdTime: positive,
            cooldown: nonNegative,
            releasePush: nonNegative,
          })
          .strict(),
      })
      .strict(),
    spawning: z.object({ offscreenMargin: nonNegative, height: nonNegative }).strict(),
    camera: z
      .object({
        height: finite,
        distance: positive,
        lookAtHeight: finite,
        lookAtDepth: finite,
        fov: finite.gt(0).lt(180),
        deadZone: nonNegative,
        allowBacktrack: z.boolean(),
        edgeMargin: nonNegative,
      })
      .strict(),
    stage: z
      .object({
        depthBand: z.tuple([finite, finite]).refine(([a, b]) => a < b, { message: 'min must be below max' }),
        floorThickness: positive,
        wallHeight: positive,
        wallThickness: positive,
      })
      .strict(),
    scoring: z
      .object({
        enemyKill: nonNegative,
        /** Hits landed close together without being hurt. */
        combo: z.object({ window: positive, minHits: z.number().int().min(1), perHit: nonNegative, perMove: nonNegative }).strict(),
        /** Points for finishing a level without taking damage. */
        noDamage: nonNegative,
        /** The points (out of 100) each part of a level's grade is worth, its style targets, and the points each grade needs. */
        grade: z
          .object({
            defence: nonNegative,
            style: nonNegative,
            speed: nonNegative,
            targetCombo: positive,
            targetMoves: positive,
            s: nonNegative,
            a: nonNegative,
            b: nonNegative,
            c: nonNegative,
          })
          .strict(),
      })
      .strict(),
    /** Endless waves in one arena, from the start menu. */
    survival: z
      .object({
        enabled: z.boolean(),
        name: z.string().min(1),
        theme: idSchema,
        music: idSchema.optional(),
        length: finite.min(30),
        props: z.array(propPlacementSchema),
        breather: nonNegative,
        budget: z.object({ start: positive, perWave: nonNegative }).strict(),
        maxEnemies: z.number().int().min(1),
        maxAlive: z.number().int().min(1),
        healthPerWave: nonNegative,
        maxShare: unit,
        spawnGap: nonNegative,
        enemies: z.array(z.object({ type: idSchema, cost: positive, fromWave: z.number().int().min(1) }).strict()).min(1),
        bosses: z.object({ every: z.number().int().min(1), types: z.array(idSchema), budget: unit, music: idSchema.optional() }).strict(),
        hazards: z.object({ every: z.number().int().min(1), options: z.array(z.object(hazardRunFields).strict()) }).strict(),
        drops: z.array(z.object({ pickup: idSchema, every: z.number().int().min(1) }).strict()),
        waveBonus: nonNegative,
      })
      .strict(),
    rules: z
      .object({
        lives: z.number().int().min(1),
        continues: z.number().int().min(0),
        respawnInvulnerability: nonNegative,
        pickupRadius: positive,
        maxSimultaneousAttackers: z.number().int().min(1),
        friendlyFire: z.boolean(),
        difficulty: z.object({ damageTaken: nonNegative, enemyHealth: positive }).strict(),
        meter: z.object({ max: positive, start: nonNegative, perDamageDealt: nonNegative, perDamageTaken: nonNegative }).strict(),
      })
      .strict(),
    input: z
      .object({
        /** One map per device: action to inputs. */
        bindings: z
          .object({
            keyboard: keyMap,
            mouse: actionMap(z.string().refine((b) => (MOUSE_INPUTS as readonly string[]).includes(b), 'not a mouse button or wheel direction')),
            gamepad: actionMap(
              z.string().refine((b) => (GAMEPAD_INPUTS as readonly string[]).includes(b) || RAW_PAD_INPUT.test(b), 'not a gamepad button or stick direction')
            ),
          })
          .strict(),
        /** Player 2's keys when two share the keyboard (keys it shares with `bindings.keyboard` go to player 2 while it plays). */
        keyboard2: keyMap,
        /** Analog sticks: no movement inside `deadZone`; past `runThreshold` the fighter runs. */
        analog: z.object({ deadZone: unit, runThreshold: unit }).strict(),
        actions: z
          .object({
            heavy: z.object({ enabled: z.boolean() }).strict(),
            special: z.object({ enabled: z.boolean() }).strict(),
            grab: z.object({ enabled: z.boolean(), trigger: z.enum(['contact', 'button']) }).strict(),
            run: z.object({ mode: z.enum(['doubleTap', 'hold', 'both']) }).strict(),
            block: z.object({ mode: z.enum(['hold', 'toggle']) }).strict(),
          })
          .strict(),
        chordWindow: finite.min(0).max(0.5),
        turnGrace: finite.min(0).max(0.5),
      })
      .strict(),
    /** Two players: enemy scaling, friendly fire, how enemies pick a player, and player 2's look. */
    coop: z
      .object({
        enemyHealth: positive,
        friendlyFire: z.boolean(),
        retargetMargin: nonNegative,
        dropInGap: nonNegative,
        p2Color: color,
        p2Model: modelRefSchema.optional(),
      })
      .strict(),
    /** Game feel on hits: each effect can be tuned or turned off. */
    feel: z
      .object({
        hitStop: z.object({ enabled: z.boolean(), base: nonNegative, perDamage: nonNegative, max: nonNegative }).strict(),
        shake: z.object({ enabled: z.boolean(), base: nonNegative, perDamage: nonNegative, max: nonNegative, decay: positive }).strict(),
        sparks: z.object({ enabled: z.boolean(), count: z.number().int().min(0).max(32), color, blockColor: color, life: positive }).strict(),
        dust: z.object({ enabled: z.boolean(), color, life: positive }).strict(),
        damageNumbers: z.object({ enabled: z.boolean(), color, playerColor: color, life: positive }).strict(),
        rumble: z
          .object({
            enabled: z.boolean(),
            base: unit,
            perDamage: nonNegative,
            max: unit,
            duration: positive,
            dealt: unit,
            ko: unit,
          })
          .strict(),
        /** A beaten enemy flies back, lands and fades. */
        ko: z
          .object({
            enabled: z.boolean(),
            launch: z.object({ x: nonNegative, y: nonNegative }).strict(),
            hitStop: nonNegative,
            shake: nonNegative,
            rest: nonNegative,
            fade: nonNegative,
          })
          .strict(),
        bossKo: z
          .object({ enabled: z.boolean(), hitStop: nonNegative, shake: nonNegative, slowMotion: z.number().gt(0).max(1), duration: nonNegative })
          .strict(),
      })
      .strict(),
    /** Which sound plays for each game event (ids in the content's `sounds`); leave one out for silence. */
    audio: z
      .object({
        hit: idSchema.optional(),
        hurt: idSchema.optional(),
        block: idSchema.optional(),
        ko: idSchema.optional(),
        pickup: idSchema.optional(),
        clear: idSchema.optional(),
        /** A weapon breaks. */
        break: idSchema.optional(),
        /** A beaten enemy's body hits the floor. */
        land: idSchema.optional(),
      })
      .strict(),
  })
  .strict()

// ------------------------------------------------------------ themes, props

export const backdropLayerSchema = z
  .object({
    kind: z.enum(['skyline', 'hills', 'band']),
    color,
    height: positive,
    distance: nonNegative,
    parallax: fraction,
    seed: z.number().int(),
  })
  .strict()

export const themeSchema = z
  .object({
    sky: color,
    fog: z
      .object({ color, near: nonNegative, far: positive })
      .strict()
      .refine((f) => f.near < f.far, { message: 'near must be below far' })
      .optional(),
    lighting: z
      .object({
        ambient: nonNegative,
        sun: z.object({ color, intensity: nonNegative }).strict(),
        hemisphere: z.object({ sky: color, ground: color, intensity: nonNegative }).strict(),
      })
      .strict(),
    ground: z.object({ color, tile: color, laneEdge: color }).strict(),
    wall: z.object({ color, pillar: color, accent: color }).strict(),
    backdrop: z.array(backdropLayerSchema).max(8),
  })
  .strict()

export const propSchema = z
  .object({
    shape: z.enum(['box', 'cylinder']),
    size: z.tuple([positive, positive, positive]),
    color,
    solid: z.boolean(),
    breakable: z.object({ health: positive, drop: dropSchema.optional() }).strict().optional(),
    /** Weapon id: grab beside it to lift it (it becomes that weapon). */
    liftable: idSchema.optional(),
  })
  .strict()

// ------------------------------------------------------------------- levels

export const waveSchema = z.object({ enemies: z.array(spawnSchema).min(1), maxAlive: z.number().int().positive().optional() }).strict()

export const triggerSchema = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('wave'), at: nonNegative, lock: z.boolean().optional(), waves: z.array(waveSchema).min(1) })
    .strict(),
  z.object({ kind: z.literal('goal'), at: nonNegative }).strict(),
  z
    .object({
      kind: z.literal('boss'),
      at: nonNegative,
      /** Enemy type id; must have a `boss` block. */
      enemy: idSchema,
      from: z.enum(['right', 'left', 'placed']),
      offset: finite.optional(),
      depth: fraction.optional(),
      /** Music id played while the boss is alive. */
      music: idSchema.optional(),
      intro: z.boolean().optional(),
      endsLevel: z.boolean().optional(),
    })
    .strict(),
  z.object({ kind: z.literal('hazard'), at: nonNegative, ...hazardRunFields }).strict(),
])

export const levelItemSchema = z.object({ at: nonNegative, pickup: idSchema, depth: fraction.optional() }).strict()

export const segmentSchema = z
  .object({
    length: positive,
    triggers: z.array(triggerSchema),
    items: z.array(levelItemSchema).optional(),
    props: z.array(propPlacementSchema).optional(),
  })
  .strict()

export const levelSchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    theme: idSchema,
    /** Music that loops while the level plays. */
    music: idSchema.optional(),
    /** Target time in seconds, for the grade; guessed from the level when left out. */
    par: positive.optional(),
    segments: z.array(segmentSchema).min(1),
  })
  .strict()

// --------------------------------------------------------------------- pack

export const packMetaSchema = z
  .object({
    author: z.string().min(1),
    description: z.string(),
    license: z.string().min(1),
    /** Image asset id. */
    cover: idSchema.optional(),
    /** The published pack this one was remixed from: credit that stays with the remix. */
    remixOf: z
      .object({ id: idSchema, version: z.string().min(1), name: z.string().min(1), owner: z.string().min(1) })
      .strict()
      .optional(),
  })
  .strict()

export const packSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    id: idSchema,
    name: z.string().min(1),
    version: z.string().regex(/^\d+\.\d+\.\d+$/, 'must be a version like 1.0.0'),
    meta: packMetaSchema,
    assets: z.array(assetSchema).default([]),
    settings: settingsSchema.partial().default({}),
    moves: z.record(idSchema, moveSchema).default({}),
    projectiles: z.record(idSchema, projectileSchema).default({}),
    weapons: z.record(idSchema, weaponSchema).default({}),
    hazards: z.record(idSchema, hazardSchema).default({}),
    /** Fighters to choose besides the `player` settings. */
    fighters: z.record(idSchema, fighterSchema).default({}),
    ai: z.record(idSchema, aiBehaviorSchema).default({}),
    enemyTypes: z.record(idSchema, enemyTypeSchema).default({}),
    pickups: z.record(idSchema, pickupSchema).default({}),
    themes: z.record(idSchema, themeSchema).default({}),
    props: z.record(idSchema, propSchema).default({}),
    sounds: z.record(idSchema, soundSchema).default({}),
    music: z.record(idSchema, musicSchema).default({}),
    /** In play order. A level with the same id as an earlier pack's replaces it in place. */
    levels: z.array(levelSchema).default([]),
  })
  .strict()

// -------------------------------------------------------------------- types

export type AssetDef = z.infer<typeof assetSchema>
export type ModelRefDef = z.infer<typeof modelRefSchema>
export type MoveDefData = z.infer<typeof moveSchema>
export type ProjectileDefData = z.infer<typeof projectileSchema>
export type WeaponDefData = z.infer<typeof weaponSchema>
export type HazardDefData = z.infer<typeof hazardSchema>
export type FighterDefData = z.infer<typeof fighterSchema>
export type AiBehaviorDef = z.infer<typeof aiBehaviorSchema>
export type PickupDefData = z.infer<typeof pickupSchema>
export type EnemyTypeData = z.infer<typeof enemyTypeSchema>
export type Settings = z.infer<typeof settingsSchema>
export type LevelDef = z.infer<typeof levelSchema>
export type ThemeDefData = z.infer<typeof themeSchema>
export type PropDefData = z.infer<typeof propSchema>
export type SoundDefData = z.infer<typeof soundSchema>
export type MusicDefData = z.infer<typeof musicSchema>
export type PackMeta = z.infer<typeof packMetaSchema>
/** A pack after parsing (defaults filled in). */
export type Pack = z.infer<typeof packSchema>
/** A pack as written in JSON (sections may be left out). */
export type PackInput = z.input<typeof packSchema>
