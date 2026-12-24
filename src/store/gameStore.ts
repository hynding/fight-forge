import type { InputDevice, PadLabelSet } from '../sim/input'
import { NO_POOLS, cancelRequests, forgetAll, releaseTokens, requestTokenFor, type TokenPools } from '../sim/tokens'
import { create } from 'zustand'
import type { EnemyType } from '../types/game'
import { getConfig, getLevels } from '../content/active'
import { applyPickup, type PickupInstance } from '../sim/pickups'
import type { PropInstance } from '../sim/props'
import type { HeldWeapon } from '../sim/weapons'
import type { Level } from '../sim/level'
import { NO_COMBO, NO_STATS, addHit, comboBonus, gradeLevel, parTime, statsWithHit, type Combo, type GradeResult, type LevelStats } from '../sim/style'
import { fighterPlayer, pickFighter, type FighterId, type PlayerDef } from '../sim/fighters'
import { loadFighterPicks } from './fighterPicks'
import { joinOutcome, type P2Controls } from '../sim/coop'


export interface Enemy {
  id: string
  type: EnemyType
  health: number
  maxHealth: number
  position: [number, number, number]
}

/** One player's state: health, lives, meter and the weapon in hand (for the HUD). */
export interface PlayerState {
  /** 1 for player 1 (`p1` in the scene), 2 for player 2. */
  slot: number
  /** Who they play: a `fighters` id, or null for the first fighter (the `player` settings). */
  fighter: FighterId
  health: number
  maxHealth: number
  /** Lives left, including the current one. Losing the last puts the player out. */
  lives: number
  /** The special meter (see `rules.meter`); kept between levels of a run. */
  meter: number
  /** Incremented when the player loses a life or continues; the player respawns on change. */
  respawnCount: number
  /** The weapon in the player's hands, for the HUD (the player's runtime is the truth). */
  weapon: HeldWeapon | null
  /** This player's share of the score this run, and the enemies they defeated this level. */
  score: number
  kos: number
  /** Hits landed in a row, and what the last combo paid (a new `id` each time). */
  combo: Combo
  comboPaid: { id: number; hits: number; points: number } | null
  /** What they did this level, for its grade. Kept through lost lives and continues. */
  stats: LevelStats
  /** What player 2 plays with (null for player 1, who has the keyboard, mouse and first pad). */
  controls: P2Controls | null
}

/** Who player `slot` starts as: their pick in this browser, or (player 2) somebody the others aren't playing. */
const pickedFighter = (slot: number, others: readonly PlayerState[] = []): FighterId =>
  pickFighter(
    getConfig(),
    slot,
    loadFighterPicks(),
    others.map((p) => p.fighter)
  )

/** A player as a run starts them. */
export const freshPlayer = (slot: number, controls: P2Controls | null = null, fighter: FighterId = pickedFighter(slot)): PlayerState => {
  const config = getConfig()
  const { maxHealth } = fighterPlayer(config, fighter)
  return {
    slot,
    fighter,
    health: maxHealth,
    maxHealth,
    lives: config.rules.lives,
    meter: config.rules.meter.start,
    respawnCount: 0,
    weapon: null,
    score: 0,
    kos: 0,
    combo: NO_COMBO,
    comboPaid: null,
    stats: NO_STATS,
    controls,
  }
}

/** A player's state by slot, if that player is in the game. */
export const playerState = (s: Pick<GameState, 'players'>, slot: number): PlayerState | undefined => s.players.find((p) => p.slot === slot)

/** What a player's fighter is like: the `player` settings with their fighter's changes. */
export const playerDef = (s: Pick<GameState, 'players'>, slot: number): PlayerDef => fighterPlayer(getConfig(), playerState(s, slot)?.fighter ?? null)

/** The fighters being played, for a record ("ACE + WREN"); undefined when the content doesn't name them. */
export const fighterNames = (s: Pick<GameState, 'players'>): string | undefined => {
  const names = s.players.flatMap((p) => playerDef(s, p.slot).name ?? [])
  return names.length === s.players.length ? names.join(' + ') : undefined
}

/** The players with `slot` changed by `f` (others unchanged). */
const withPlayer = (players: PlayerState[], slot: number, f: (p: PlayerState) => Partial<PlayerState> | null): PlayerState[] =>
  players.map((p) => {
    if (p.slot !== slot) return p
    const patch = f(p)
    return patch ? { ...p, ...patch } : p
  })

/** Ends a player's combo: its bonus goes to them (the caller adds it to the team score). */
const payCombo = (p: PlayerState): { patch: Partial<PlayerState>; points: number } => {
  if (p.combo.hits === 0) return { patch: {}, points: 0 }
  const points = comboBonus(p.combo, getConfig().scoring.combo)
  return {
    patch: {
      combo: NO_COMBO,
      ...(points > 0 ? { score: p.score + points, comboPaid: { id: (p.comboPaid?.id ?? 0) + 1, hits: p.combo.hits, points } } : {}),
    },
    points,
  }
}

/** How a finished level went: its grade, this level's own score, and the no-damage bonus in it. */
export interface LevelResult extends GradeResult {
  score: number
  noDamage: number
  bestCombo: number
}

type GameScreen = 'menu' | 'loading' | 'playing' | 'forge' | 'gallery'

/** What the HUD shows about the level. Per-frame level state lives in the level runtime. */
export interface LevelProgress {
  levelName: string
  /** Set when the goal is reached; the scene freezes and shows the results overlay. */
  complete: boolean
  /** "GO →" after a screen lock is released. */
  goPrompt: boolean
  /** e.g. "Wave 2/3" during a fight, null otherwise. */
  waveLabel: string | null
  /** Seconds of game time the level took; set when it's complete. */
  time: number | null
  /** The boss fight under way: the HUD's boss bar (health is read from `enemies`). */
  boss: BossProgress | null
  /** The boss's name card is showing: the fight is frozen until it goes. */
  bossIntro: boolean
  /** Seconds the last boss fight took, for the results. */
  bossTime: number | null
  /** The grade and score; set when it's complete. */
  result: LevelResult | null
  /** The survival run, when one is being played. */
  survival: SurvivalProgress | null
}

/** A survival run: the wave under way (or just cleared, in a breather), and the seconds survived. */
export interface SurvivalProgress {
  wave: number
  phase: 'breather' | 'fight'
  time: number
}

export interface BossProgress {
  /** Enemy id of the boss. */
  id: string
  title: string
  subtitle?: string
  /** Phase thresholds (fractions of max health), for the bar's ticks. */
  thresholds: number[]
  /** Game time the fight started. */
  startedAt: number
}

const INITIAL_LEVEL_PROGRESS: LevelProgress = {
  levelName: '',
  complete: false,
  goPrompt: false,
  waveLabel: null,
  time: null,
  boss: null,
  bossIntro: false,
  bossTime: null,
  result: null,
  survival: null,
}

interface GameState {
  /** Who's playing, by slot (player 1 first). */
  players: PlayerState[]
  score: number
  /** The team score this level started with, so the level has its own. */
  levelStartScore: number
  enemies: Enemy[]
  isGameOver: boolean
  isPaused: boolean
  gameScreen: GameScreen
  /** Who may attack each player now, and who is queued, by player id (see src/sim/tokens.ts). */
  attackTokens: TokenPools
  /** Incremented on every reset. App keys GameScene on it so a restart remounts the scene. */
  gameId: number
  levelProgress: LevelProgress
  /** Debug overlay: draw hurtboxes and active hitboxes (toggle with H). Survives restarts. */
  showHitboxes: boolean
  /** The device last used, so on-screen prompts name its buttons. */
  inputDevice: InputDevice
  /** The controller's button names, once one has pressed something (null before). */
  padLabels: PadLabelSet | null
  /** Players chosen on the start menu (1 or 2). Either way player 2 can drop in. */
  expectedPlayers: number
  /** The Forge's "2 players" toggle: sandbox fights start with player 2 in (on the second keyboard map). */
  forgeTwoPlayers: boolean
  /** Which of the active levels (`getLevels()`) is being played. */
  levelIndex: number
  /** A Forge sandbox fight, played instead of the active levels; leaving it returns to the Forge. */
  sandbox: Level | null
  /** Playing survival (the content's `survival` arena) instead of the levels: one set of lives, no continues. */
  survival: boolean
  /** A sandbox boss starts with this fraction of its health (the Forge's "from phase N"). */
  sandboxBossHealth: number
  /** A sandbox player starts holding this weapon (the Forge's "Fight with it"). */
  sandboxWeapon: string | null
  /** Where a sandbox came from in the Forge, so editing mid-fight can come back to it. */
  playtest: PlaytestOrigin | null
  /** The Forge is open over a paused sandbox (the scene stays mounted underneath). */
  editing: boolean
  /** Continues left after a game over (`rules.continues` per run). */
  continuesLeft: number
  /** Enemies defeated this level, and this run. */
  kos: number
  runKos: number
  /** Items on the ground. */
  pickups: PickupInstance[]
  /** Props standing on the stage (broken or lifted ones are removed). */
  props: PropInstance[]
  /** Imported content packs, in load order after the default pack (see src/content/library.ts). */
  packs: PackSummary[]
  /** Why the chosen packs can't be played together, if they can't; the menu won't start a run meanwhile. */
  contentError: string | null

  // Actions
  /** Damage to a player: at 0 health they lose a life; losing the last puts them out, and with every player out it's game over. */
  /** A hurt player's combo ends, unless the hit was guarded (`chip`). */
  damagePlayer: (slot: number, damage: number, chip?: boolean) => void
  /** Player `slot` landed a hit with `move` (a move or projectile id). */
  landCombo: (slot: number, move: string) => void
  /** The player's combo ran out: pay its bonus. */
  endCombo: (slot: number) => void
  /** Pay health for a move: never below 1, and never a lost life. */
  spendHealth: (slot: number, amount: number) => void
  /** Fill a player's special meter (up to `rules.meter.max`). */
  gainMeter: (slot: number, amount: number) => void
  /** Spend meter on a move; false (and nothing spent) without enough. */
  spendMeter: (slot: number, amount: number) => boolean
  healPlayer: (slot: number, amount: number) => void
  /** Adds to the team score, and to player `slot`'s share if given. */
  addScore: (points: number, slot?: number) => void
  spawnEnemy: (enemy: Enemy) => void
  removeEnemy: (id: string) => void
  /** Damage to an enemy; a KO scores, credited to player `by` if given. */
  damageEnemy: (id: string, damage: number, by?: number) => void
  /**
   * Player `slot` presses to join with `controls`: a new player drops in, or
   * one out of lives comes back by spending a continue. False if they can't.
   */
  joinPlayer: (slot: number, controls: P2Controls) => boolean
  setExpectedPlayers: (count: number) => void
  /** Restarts the current level with a fresh run (lives, continues, score). */
  resetGame: () => void
  /** Starts a new run at a level (from the menu); goes through the loading screen. */
  startRun: (levelIndex: number) => void
  /** Starts a survival run; goes through the loading screen. */
  startSurvival: () => void
  /** Starts a Forge sandbox fight in a generated level (through the loading screen). */
  /** `players` defaults to the Forge's "2 players" toggle. */
  startSandbox: (level: Level, origin?: PlaytestOrigin, opts?: { bossHealth?: number; weapon?: string; players?: number; fighter?: FighterId }) => void
  setForgeTwoPlayers: (on: boolean) => void
  /** Player `slot` switches what they play with (player 2 picking up a controller). */
  setPlayerControls: (slot: number, controls: P2Controls) => void
  /** Mid-sandbox: open the Forge over the paused fight. */
  editPlaytest: () => void
  /** Close the Forge and carry on with the paused fight. */
  resumePlaytest: () => void
  /** Leaves the run: back to the menu, or to the Forge from a sandbox. */
  quitRun: () => void
  /** After a level's results: the next level, keeping score and lives. */
  nextLevel: () => void
  /** After a game over: spend a continue to carry on where you fell, with full lives. */
  continueGame: () => void
  spawnPickup: (item: PickupInstance) => void
  /** Player `slot` collects a pickup (a heal heals that player). */
  collectPickup: (id: string, slot: number) => void
  /** Places a level's props (ids are stable, so placing twice changes nothing). */
  placeProps: (props: PropInstance[]) => void
  /** Damages a breakable prop; true if that broke it (it's removed). */
  damageProp: (id: string, damage: number) => boolean
  /** Takes a prop off the stage (lifted). */
  removeProp: (id: string) => void
  setPlayerWeapon: (slot: number, weapon: HeldWeapon | null) => void
  togglePause: () => void
  setGameScreen: (screen: GameScreen) => void
  /** Queues for a token against player `target`; true if this enemy holds one now. */
  requestAttackToken: (id: string, target: string) => boolean
  cancelAttackRequest: (id: string) => void
  releaseAttackToken: (id: string) => void
  setLevelProgress: (patch: Partial<LevelProgress>) => void
  completeLevel: (time: number) => void
  toggleHitboxes: () => void
  /** The device last used (and a controller's label set). Only updates when it changes. */
  setInputDevice: (device: InputDevice, padLabels?: PadLabelSet) => void
  /** Called by the pack library after installing, toggling or removing packs. */
  setPacks: (packs: PackSummary[], contentError: string | null) => void
}

/** What the menu shows about an imported pack. */
export interface PackSummary {
  id: string
  name: string
  version: string
  author: string
  description: string
  /** A URL of the pack's cover image, if it has one. */
  cover?: string
  enabled: boolean
}

/**
 * Where a Forge sandbox came from: the workspace pack, and for a level
 * playtest the level as it was played and how much of its start was cut off
 * (`levelFrom`), so a stage position maps back to the level.
 */
export interface PlaytestOrigin {
  packId: string
  level?: { id: string; def: Level; cut: number }
}

/** True while the game shouldn't advance: paused, editing in the Forge, game over, level complete, or a boss's name card. */
export const isFrozen = (s: Pick<GameState, 'isPaused' | 'isGameOver' | 'levelProgress'> & { editing?: boolean }): boolean =>
  s.isPaused || !!s.editing || s.isGameOver || s.levelProgress.complete || s.levelProgress.bossIntro

const FRESH_LEVEL_STATS = { kos: 0, combo: NO_COMBO, comboPaid: null, stats: NO_STATS }

/** Everything a level starts with; the scene remounts on the new `gameId`. */
const freshLevel = (state: GameState): Partial<GameState> => ({
  enemies: [],
  pickups: [],
  props: [],
  players: state.players.map((p) => ({ ...p, weapon: null, ...FRESH_LEVEL_STATS })),
  levelStartScore: state.score,
  attackTokens: NO_POOLS,
  isGameOver: false,
  isPaused: false,
  levelProgress: INITIAL_LEVEL_PROGRESS,
  kos: 0,
  gameId: state.gameId + 1,
})

/** Adds `points` to player `slot`'s share (and a KO if `ko`). */
const credit = (players: PlayerState[], slot: number | undefined, points: number, ko = false): PlayerState[] =>
  slot === undefined ? players : withPlayer(players, slot, (p) => ({ score: p.score + points, kos: p.kos + (ko ? 1 : 0) }))

/** The players of a new run, as whoever they've picked. */
const pickedPlayers = (state: GameState): PlayerState[] =>
  state.players.reduce<PlayerState[]>((all, p) => [...all, freshPlayer(p.slot, p.controls, pickedFighter(p.slot, all))], [])

/** Everything a run starts with. */
const freshRun = (state: GameState): Partial<GameState> => ({
  players: state.players.map((p) => freshPlayer(p.slot, p.controls, p.fighter)),
  score: 0,
  levelStartScore: 0,
  continuesLeft: getConfig().rules.continues,
  runKos: 0,
})

export const useGameStore = create<GameState>((set, get) => ({
  players: [freshPlayer(1)],
  score: 0,
  levelStartScore: 0,
  enemies: [],
  isGameOver: false,
  isPaused: false,
  gameScreen: 'menu',
  attackTokens: NO_POOLS,
  gameId: 0,
  levelProgress: INITIAL_LEVEL_PROGRESS,
  showHitboxes: false,
  inputDevice: 'keyboard',
  padLabels: null,
  expectedPlayers: 1,
  forgeTwoPlayers: false,
  packs: [],
  contentError: null,
  levelIndex: 0,
  sandbox: null,
  survival: false,
  sandboxBossHealth: 1,
  sandboxWeapon: null,
  playtest: null,
  editing: false,
  continuesLeft: getConfig().rules.continues,
  kos: 0,
  runKos: 0,
  pickups: [],
  props: [],

  toggleHitboxes: () => set((state) => ({ showHitboxes: !state.showHitboxes })),
  setInputDevice: (device, padLabels) => {
    const s = get()
    const labels = padLabels ?? s.padLabels
    if (s.inputDevice !== device || s.padLabels !== labels) set({ inputDevice: device, padLabels: labels })
  },
  setPacks: (packs, contentError) => set({ packs, contentError }),

  spendHealth: (slot, amount) =>
    set((s) => ({ players: withPlayer(s.players, slot, (p) => ({ health: Math.max(1, p.health - amount) })) })),
  gainMeter: (slot, amount) => {
    const max = getConfig().rules.meter.max
    const s = get()
    const p = playerState(s, slot)
    if (!p) return
    const next = Math.min(max, p.meter + Math.max(0, amount))
    if (next !== p.meter) set({ players: withPlayer(s.players, slot, () => ({ meter: next })) })
  },
  spendMeter: (slot, amount) => {
    const s = get()
    const p = playerState(s, slot)
    if (!p || p.meter + 1e-9 < amount) return false
    set({ players: withPlayer(s.players, slot, () => ({ meter: Math.max(0, p.meter - amount) })) })
    return true
  },
  damagePlayer: (slot, damage, chip = false) =>
    set((state) => {
      if (state.isGameOver || state.levelProgress.complete) return {}
      let score = state.score
      const players = withPlayer(state.players, slot, (p) => {
        if (p.lives <= 0) return null
        const health = Math.max(0, p.health - damage)
        const combo = chip && health > 0 ? { patch: {}, points: 0 } : payCombo(p)
        score += combo.points
        const hurt = { ...combo.patch, stats: { ...p.stats, damageTaken: p.stats.damageTaken + (p.health - health) } }
        if (health > 0) return { ...hurt, health }
        // Out of health: lose a life and respawn, or the player is out on the last one.
        if (p.lives > 1) return { ...hurt, lives: p.lives - 1, health: p.maxHealth, respawnCount: p.respawnCount + 1 }
        return { ...hurt, health: 0, lives: 0 }
      })
      // Every player out: game over.
      return players.every((p) => p.lives <= 0) ? { players, score, isGameOver: true } : { players, score }
    }),

  landCombo: (slot, move) =>
    set((state) => {
      if (state.isGameOver || state.levelProgress.complete) return {}
      return {
        players: withPlayer(state.players, slot, (p) => {
          const combo = addHit(p.combo, move)
          return { combo, stats: statsWithHit(p.stats, combo, move) }
        }),
      }
    }),

  endCombo: (slot) =>
    set((state) => {
      let points = 0
      const players = withPlayer(state.players, slot, (p) => {
        const paid = payCombo(p)
        points = paid.points
        return paid.patch
      })
      return { players, score: state.score + points }
    }),

  healPlayer: (slot, amount) =>
    set((state) => ({
      players: withPlayer(state.players, slot, (p) => (p.lives > 0 ? { health: Math.min(p.maxHealth, p.health + amount) } : null)),
    })),

  addScore: (points, slot) =>
    set((state) => ({
      score: state.score + points,
      players: credit(state.players, slot, points),
    })),

  joinPlayer: (slot, controls) => {
    const state = get()
    if (isFrozen(state) || state.gameScreen !== 'playing') return false
    const player = playerState(state, slot)
    const outcome = joinOutcome(player, state.continuesLeft)
    if (outcome === 'new') {
      const players = [...state.players, freshPlayer(slot, controls, pickedFighter(slot, state.players))].sort((a, b) => a.slot - b.slot)
      set({ players })
    } else if (outcome === 'continue' && player) {
      const lives = getConfig().rules.lives
      set({
        continuesLeft: state.continuesLeft - 1,
        players: withPlayer(state.players, slot, (p) => ({ lives, health: p.maxHealth, controls, respawnCount: p.respawnCount + 1 })),
      })
    }
    return outcome !== null
  },

  setForgeTwoPlayers: (on) => set({ forgeTwoPlayers: on }),

  setPlayerControls: (slot, controls) => set((state) => ({ players: withPlayer(state.players, slot, (p) => (p.controls === controls ? null : { controls })) })),

  setExpectedPlayers: (count) => set({ expectedPlayers: Math.max(1, Math.min(2, Math.round(count))) }),

  spawnEnemy: (enemy) =>
    set((state) => ({
      enemies: [...state.enemies, enemy],
    })),

  removeEnemy: (id) =>
    set((state) => ({
      enemies: state.enemies.filter((e) => e.id !== id),
      attackTokens: forgetAll(state.attackTokens, id),
    })),

  // Applies damage and, when health reaches 0, removes the enemy and awards the
  // kill score in the same update, so a kill can never be scored twice and a
  // dead enemy never lingers for a frame.
  damageEnemy: (id, damage, by) =>
    set((state) => {
      if (state.isGameOver || state.levelProgress.complete) return {}
      const target = state.enemies.find((e) => e.id === id)
      if (!target) return {}

      const health = Math.max(0, target.health - damage)
      if (health > 0) {
        return {
          enemies: state.enemies.map((e) => (e.id === id ? { ...e, health } : e)),
        }
      }

      return {
        enemies: state.enemies.filter((e) => e.id !== id),
        score: state.score + getConfig().scoring.enemyKill,
        players: credit(state.players, by, getConfig().scoring.enemyKill, true),
        attackTokens: forgetAll(state.attackTokens, id),
        kos: state.kos + 1,
        runKos: state.runKos + 1,
      }
    }),

  resetGame: () =>
    set((state) => ({
      ...freshLevel(state),
      ...freshRun(state),
      ...(state.survival ? { continuesLeft: 0 } : {}),
      // Keep a menu screen; restarting from the game goes back to playing.
      gameScreen: state.gameScreen === 'menu' || state.gameScreen === 'forge' || state.gameScreen === 'gallery' ? state.gameScreen : 'playing',
      editing: false,
    })),

  startRun: (levelIndex) =>
    set((state) => ({
      ...freshLevel(state),
      ...freshRun(state),
      players: pickedPlayers(state),
      levelIndex: Math.max(0, Math.min(getLevels().length - 1, levelIndex)),
      sandbox: null,
      survival: false,
      playtest: null,
      editing: false,
      gameScreen: 'loading',
    })),

  startSurvival: () =>
    set((state) => ({
      ...freshLevel(state),
      ...freshRun(state),
      players: pickedPlayers(state),
      continuesLeft: 0,
      levelIndex: 0,
      sandbox: null,
      survival: true,
      playtest: null,
      editing: false,
      gameScreen: 'loading',
    })),

  startSandbox: (level, origin, opts) => {
    const first = freshPlayer(1, null, opts?.fighter)
    set((state) => ({
      ...freshLevel(state),
      ...freshRun(state),
      // With two, player 2 starts on the second keyboard map (a controller's attack takes them onto it).
      players:
        (opts?.players ?? (state.forgeTwoPlayers ? 2 : 1)) >= 2
          ? [first, freshPlayer(2, playerState(state, 2)?.controls ?? 'keyboard2', pickedFighter(2, [first]))]
          : [first],
      levelIndex: 0,
      sandbox: level,
      survival: false,
      sandboxBossHealth: opts?.bossHealth ?? 1,
      sandboxWeapon: opts?.weapon ?? null,
      playtest: origin ?? null,
      editing: false,
      gameScreen: 'loading',
    }))
  },

  editPlaytest: () => set((state) => (state.sandbox && state.gameScreen === 'playing' ? { editing: true, isPaused: false } : {})),

  resumePlaytest: () => set({ editing: false }),

  quitRun: () =>
    set((state) => ({
      ...freshLevel(state),
      ...freshRun(state),
      // Back at the menu, the next run starts with player 1; player 2 drops in again.
      players: [freshPlayer(1)],
      gameScreen: state.sandbox ? 'forge' : 'menu',
      sandbox: null,
      survival: false,
      playtest: null,
      editing: false,
    })),

  nextLevel: () =>
    set((state) =>
      state.levelProgress.complete && !state.sandbox && state.levelIndex + 1 < getLevels().length
        ? {
            ...freshLevel(state),
            levelIndex: state.levelIndex + 1,
            players: state.players.map((p) => ({ ...p, health: p.maxHealth, weapon: null, ...FRESH_LEVEL_STATS })),
          }
        : {}
    ),

  continueGame: () =>
    set((state) =>
      state.isGameOver && state.continuesLeft > 0
        ? {
            isGameOver: false,
            continuesLeft: state.continuesLeft - 1,
            // Everyone who was out comes back with full lives.
            players: state.players.map((p) =>
              p.lives > 0 ? p : { ...p, lives: getConfig().rules.lives, health: p.maxHealth, respawnCount: p.respawnCount + 1 }
            ),
          }
        : {}
    ),

  spawnPickup: (item) =>
    set((state) =>
      state.pickups.some((p) => p.id === item.id) ? {} : { pickups: [...state.pickups, item] }
    ),

  collectPickup: (id, slot) =>
    set((state) => {
      const item = state.pickups.find((p) => p.id === id)
      const player = playerState(state, slot)
      if (!item || !player || state.isGameOver || state.levelProgress.complete) return {}
      const def = getConfig().pickups[item.pickup]
      const got = def ? applyPickup({ health: player.health, maxHealth: player.maxHealth, score: state.score }, def) : {}
      let players = got.health !== undefined ? withPlayer(state.players, slot, () => ({ health: got.health })) : state.players
      if (got.score !== undefined) players = credit(players, slot, got.score - state.score)
      return {
        pickups: state.pickups.filter((p) => p.id !== id),
        ...(got.score !== undefined ? { score: got.score } : {}),
        players,
      }
    }),

  placeProps: (props) =>
    set((state) => {
      const fresh = props.filter((p) => !state.props.some((q) => q.id === p.id))
      return fresh.length ? { props: [...state.props, ...fresh] } : {}
    }),

  damageProp: (id, damage) => {
    const prop = get().props.find((p) => p.id === id)
    if (!prop || !Number.isFinite(prop.health) || damage <= 0) return false
    const health = prop.health - damage
    set((state) => ({
      props: health <= 0 ? state.props.filter((p) => p.id !== id) : state.props.map((p) => (p.id === id ? { ...p, health } : p)),
    }))
    return health <= 0
  },

  removeProp: (id) => set((state) => ({ props: state.props.filter((p) => p.id !== id) })),

  setPlayerWeapon: (slot, weapon) =>
    set((state) => ({ players: withPlayer(state.players, slot, () => ({ weapon: weapon ? { ...weapon } : null })) })),

  // Pausing is meaningless once the game or level is over (their overlay owns the screen).
  togglePause: () =>
    set((state) =>
      state.isGameOver || state.levelProgress.complete ? {} : { isPaused: !state.isPaused }
    ),

  setGameScreen: (screen) =>
    set({
      gameScreen: screen,
      editing: false,
    }),

  requestAttackToken: (id, target) => {
    const r = requestTokenFor(get().attackTokens, target, id, getConfig().rules.maxSimultaneousAttackers)
    if (r.pools !== get().attackTokens) set({ attackTokens: r.pools })
    return r.granted
  },

  cancelAttackRequest: (id) => {
    const pools = cancelRequests(get().attackTokens, id)
    if (pools !== get().attackTokens) set({ attackTokens: pools })
  },

  releaseAttackToken: (id) => {
    const pools = releaseTokens(get().attackTokens, id)
    if (pools !== get().attackTokens) set({ attackTokens: pools })
  },

  setLevelProgress: (patch) =>
    set((state) => ({ levelProgress: { ...state.levelProgress, ...patch } })),

  completeLevel: (time) =>
    set((state) => {
      if (state.isGameOver) return {}
      const config = getConfig()
      const { scoring } = config
      let score = state.score
      let noDamage = 0
      // Running combos pay out, and a clean level earns its bonus.
      const players = state.players.map((p) => {
        const combo = payCombo(p)
        const bonus = p.lives > 0 && p.stats.damageTaken === 0 ? scoring.noDamage : 0
        score += combo.points + bonus
        noDamage += bonus
        const paid = { ...p, ...combo.patch }
        return { ...paid, score: paid.score + bonus }
      })
      const level = state.sandbox ?? getLevels()[state.levelIndex]
      const par = level ? parTime(level, (t) => config.enemyTypes[t]?.maxHealth ?? 0, Math.min(...state.players.map((p) => playerDef(state, p.slot).walkSpeed))) : time
      return {
        players,
        score,
        levelProgress: {
          ...state.levelProgress,
          complete: true,
          goPrompt: false,
          waveLabel: null,
          time,
          result: {
            ...gradeLevel(players, time, par, scoring.grade),
            score: score - state.levelStartScore,
            noDamage,
            bestCombo: Math.max(0, ...players.map((p) => p.stats.bestCombo)),
          },
        },
        isPaused: false,
      }
    }),
}))
