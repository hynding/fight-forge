import type { SurvivalSettings } from '../sim/survival'
import type { Moveset } from '../sim/moveset'
import type { FighterDef } from '../sim/fighters'
import type { HazardDef } from '../sim/hazards'
import type { ClipMap, ClipRef } from '../sim/animation'
import type { MoveSet } from '../sim/moves'
import type { ReactionConfig } from '../sim/reactions'
import type { ActionsConfig } from '../sim/defense'
import type { AiBehavior } from '../sim/controllers'
import type { AttackDef } from '../sim/attacks'
import type { BossDef } from '../sim/boss'
import { DEFAULT_CONTENT } from '../content/defaultContent'
import type { DropDef, PickupDef } from '../sim/pickups'
import type { ActionSettings, Bindings, DeviceBindings } from '../sim/input'
import type { BackdropLayer } from '../sim/backdrop'
import type { PropDef } from '../sim/props'
import type { ProjectileDef } from '../sim/projectiles'
import type { WeaponDef } from '../sim/weapons'
import type { AudioSettings, MusicDef, SoundDef } from '../audio/types'
import type { ScoringSettings } from '../sim/style'
import type { FeelSettings } from '../sim/feel'

/**
 * Every gameplay tuning value in one typed object. The values come from
 * content packs (`content/default/*.json` is the default pack), validated by
 * the schemas in `src/content/schemas.ts`, which mirror these types.
 *
 * Units: distances in world units, speeds in units/s, times in seconds of game
 * time (see `gameStep`), unless the field name says otherwise.
 */

export type Vec3 = [number, number, number]

/**
 * How a fighter looks. `offset` and `scale` are multiplied by the fighter's
 * own scale. Either way, gameplay (collider, hit ranges) never depends on it.
 */
export type ModelRef =
  /** The built-in box humanoid; also the fallback when a glTF is missing or fails. */
  | { kind: 'procedural'; offset: Vec3 }
  | {
      kind: 'gltf'
      /** URL of a .glb/.gltf (files in `public/` are served from the site root). */
      url: string
      scale: number
      offset: Vec3
      /** Radians; turns the model to face -Z (glTF models usually face +Z). */
      rotationY: number
      /** Material names recolored with the fighter's color. */
      tintMaterials: string[]
      /** Fighter state to animation clip. */
      clips: ClipMap
      /** Move id to animation clip; wins over the move's own `clip`, which may name another model's. */
      moveClips?: Record<string, ClipRef>
      /** The bone a weapon in hand is held at, its length along the bone's Y; without it, weapons ride in front of the body. */
      weaponBone?: string
    }

export interface EnemyTypeDef {
  maxHealth: number
  /** Uniform scale for the model and collider. */
  scale: number
  /** Chase speed. Patrol and circling are fractions of this. */
  speed: number
  /** Multiplies `enemy.aggroRange`. */
  aggression: number
  /** Which AI archetype drives it (an id in `ai`). */
  ai: string
  /** The move it throws when it gets an attack token; defaults to `enemy.attackMove`. */
  attackMove?: string
  /** Several attacks, chosen by range and weight; replaces `attackMove`. */
  attacks?: AttackDef[]
  /** Super armor: hits with at most this much hitstun (and no knockdown) don't stagger it. */
  armor?: number
  /** False: can't be grabbed (default true). */
  grabbable?: boolean
  /** Makes the type a boss: phases, poise and its own attack slot. */
  boss?: BossDef
  /** What it may drop when defeated. */
  drop?: DropDef
  /** Weapon id it starts with: it fights with the weapon's moves and drops it when knocked down. */
  weapon?: string
  color: string
  model: ModelRef
  /** Collider half extents before `scale`; defaults to `body.colliderHalfExtents`. */
  colliderHalfExtents?: Vec3
}

/** How a level's stage looks. Visual only: gameplay never reads it. */
export interface ThemeDef {
  /** Background colour above the backdrop. */
  sky: string
  /** Distance fog (world units from the camera). */
  fog?: { color: string; near: number; far: number }
  lighting: {
    ambient: number
    sun: { color: string; intensity: number }
    hemisphere: { sky: string; ground: string; intensity: number }
  }
  /** Floor colour, the lighter alternate tiles in the lane, and the lane edge lines. */
  ground: { color: string; tile: string; laneEdge: string }
  /** Back wall, its pillars, and every fifth pillar. */
  wall: { color: string; pillar: string; accent: string }
  /** Silhouette layers behind the back wall, nearest first. */
  backdrop: BackdropLayer[]
}

export interface GameConfig {
  physics: {
    gravity: Vec3
  }
  /** Shared by player and enemies, multiplied by each fighter's scale. */
  body: {
    /** Default collider half extents, before each fighter's scale. */
    colliderHalfExtents: Vec3
    /** Grounded = something solid within this distance below the body centre (half-height 1 + slack), × scale. */
    groundRayLength: number
    /** ...and vertical speed below this. */
    groundedMaxVelY: number
    /** Below this speed an axis counts as stopped (walk animation off; player deceleration snaps to 0). */
    stopSpeed: number
  }
  player: {
    /** The first fighter's name and a line about them, for the start menu. */
    name?: string
    blurb?: string
    maxHealth: number
    color: string
    model: ModelRef
    colliderHalfExtents?: Vec3
    spawnPosition: Vec3
    walkSpeed: number
    jumpVelocity: number
    /** Velocity multiplier per 60 Hz frame while no direction is held. */
    deceleration: number
    linearDamping: number
    /**
     * Which move each press starts: the first matching trigger wins. Combos
     * then chain through each move's `next` (and `branches`). One air move per jump.
     */
    moveset: Moveset
  }
  enemy: {
    /** Base aggro radius, multiplied by the type's aggression. */
    aggroRange: number
    /** Enemies attack only when this close to the player in depth (Z); reach in X comes from the AI archetype. */
    depthTolerance: number
    /** The default move an enemy throws when it gets an attack token (one per hold). */
    attackMove: string
    /** How long an enemy holds its attack token. */
    attackSlotDuration: number
    /** Wait after releasing the token before asking again. */
    attackSlotRecovery: number
    /** Velocity multiplier per 60 Hz step when not moving; 0 stops instantly. */
    deceleration: number
    minSpacing: number
    /** Spacing push strength above which an enemy counts as crowded. */
    crowdedThreshold: number
    /** Weight of the spacing push vs. the chase direction when crowded (they sum to 1). */
    avoidanceWeight: number
    /** Circling speed as a fraction of `speed` while waiting for the attack slot. */
    circleSpeedFactor: number
    linearDamping: number
    patrol: {
      retargetInterval: number
      minDistance: number
      maxDistance: number
      speedFactor: number
      arriveDistance: number
    }
  }
  /** Enemy types by id. */
  enemyTypes: Record<string, EnemyTypeDef>
  /** AI archetypes: each is a small strategy picked by enemy definitions. */
  ai: Record<string, AiBehavior>
  /** Every move by name; times in seconds, hitboxes before the attacker's scale. */
  moves: MoveSet
  reactions: ReactionConfig
  /** Running, blocking and dodging. */
  actions: ActionsConfig
  spawning: {
    /** Enemies that walk in appear this far beyond the left or right screen edge. */
    offscreenMargin: number
    /** Drop height for spawned enemies. */
    height: number
  }
  camera: {
    /** Height above the ground and distance in front of the depth lane's centre (z = 0). */
    height: number
    distance: number
    /** The camera looks at (screen centre, lookAtHeight, lookAtDepth); behind the lane puts the lane low on screen. */
    lookAtHeight: number
    lookAtDepth: number
    /** Vertical field of view in degrees. */
    fov: number
    /** The player can move this far either side of the screen centre before the camera follows. */
    deadZone: number
    /** Classic beat 'em up: once scrolled forward, the camera never scrolls back. */
    allowBacktrack: boolean
    /** Fighters stay this far inside the left and right screen edges. */
    edgeMargin: number
  }
  /** The level's length comes from its segments (see src/sim/level.ts). */
  stage: {
    /** Depth lane: fighters move within z in [min, max]. */
    depthBand: [number, number]
    floorThickness: number
    wallHeight: number
    wallThickness: number
  }
  /** Points, combos and level grades. */
  scoring: ScoringSettings
  /** Endless waves in one arena, started from the menu (see src/sim/survival.ts). */
  survival: SurvivalSettings
  /** Game flow rules. */
  rules: {
    lives: number
    /** Continues per run after a game over. */
    continues: number
    /** Seconds of invulnerability after respawning. */
    respawnInvulnerability: number
    /** The player collects a pickup within this planar distance. */
    pickupRadius: number
    /** How many enemies may attack the player at once (attack tokens). */
    maxSimultaneousAttackers: number
    /** Enemies' attacks also hit other enemies. */
    friendlyFire: boolean
    difficulty: {
      /** Multiplies damage the player takes. */
      damageTaken: number
      /** Multiplies every enemy's max health. */
      enemyHealth: number
    }
    /** The special meter: filled by landing and taking hits, spent by moveset rows with a `meter` cost. */
    meter: {
      max: number
      /** Meter at the start of a run. */
      start: number
      /** Meter per point of damage the player deals. */
      perDamageDealt: number
      /** Meter per point of damage the player takes. */
      perDamageTaken: number
    }
  }
  /** Bindings per device (keyboard keys as lowercase `KeyboardEvent.key` values, mouse buttons, gamepad buttons); the player can remap them. */
  input: {
    bindings: DeviceBindings
    /** Player 2's keys when two share the keyboard; keys it shares with `bindings.keyboard` go to player 2 while it plays. */
    keyboard2: Bindings
    /** Analog sticks: no movement inside `deadZone` (0-1); past `runThreshold` the fighter runs. */
    analog: { deadZone: number; runThreshold: number }
    /** Which optional actions are on, and how run and block behave. */
    actions: ActionSettings
    /** Seconds within which a chord's actions count as pressed together. */
    chordWindow: number
    /**
     * Seconds after turning round during which a held direction still counts
     * against the old facing, so back + attack pressed together is an `away` move.
     */
    turnGrace: number
  }
  /** Two players. */
  coop: {
    /** Multiplies every enemy's max health while two players are in the game. */
    enemyHealth: number
    /** Players' hits (and throws and projectiles) also hurt the other player. */
    friendlyFire: boolean
    /** How much closer (metres) another player must be before an enemy switches to them. */
    retargetMargin: number
    /** How far beside their partner (metres) a player drops in. */
    dropInGap: number
    /** Player 2's colour (player 1's fighter, recoloured). */
    p2Color: string
    /** Player 2's own model, if not player 1's. */
    p2Model?: ModelRef
  }
  /** Items by name, placed by levels or dropped by enemies. */
  pickups: Record<string, PickupDef>
  /** Stage looks by id; each level names one. */
  themes: Record<string, ThemeDef>
  /** Stage objects by id (crates, barrels, walls, platforms), placed by levels. */
  props: Record<string, PropDef>
  /** Things moves throw (knives, barrels) by id. */
  projectiles: Record<string, ProjectileDef>
  /** Things fighters pick up and fight with (pipes, knives, barrels) by id. */
  weapons: Record<string, WeaponDef>
  /** What the stage itself throws at the fighters: trucks, falling crates. */
  hazards: Record<string, HazardDef>
  /** Fighters the players can choose besides `player`, by id (only those on offer; see src/sim/fighters.ts). */
  fighters: Record<string, FighterDef>
  /** Hit-stop, screen shake, sparks, dust and damage numbers. */
  feel: FeelSettings
  /** Which sound plays for each game event. */
  audio: AudioSettings
  /** Sound effects by id. */
  sounds: Record<string, SoundDef>
  /** Music by id; each level may name one. */
  music: Record<string, MusicDef>
}

/** The box humanoid: its feet sit 0.65 below its origin, so drop it 0.35 onto the collider bottom. */
export const PROCEDURAL_MODEL: ModelRef = { kind: 'procedural', offset: [0, -0.35, 0] }

/**
 * The default pack's config (from `content/default/*.json`), for tests and
 * tools. Gameplay code reads the active content with `getConfig()` from
 * `src/content/active.ts` instead, so a loaded pack takes effect.
 */
export const DEFAULT_CONFIG: GameConfig = DEFAULT_CONTENT.config
