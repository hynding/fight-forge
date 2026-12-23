// Picks which animation clip a model plays for a fighter state. The fighter
// state machine drives animation, never the other way round: gameplay
// (hitboxes, timing) never depends on the art.

import type { FighterStateName } from './fighter'

/** A clip name, or a name with a playback speed multiplier and where in the clip to start (seconds, to skip a slow windup). */
export type ClipRef = string | { name: string; speed?: number; from?: number }

/** Fighter state to clip. Missing states fall back (see `STATE_FALLBACK`). */
export type ClipMap = Partial<Record<FighterStateName, ClipRef>>

/** Where a state looks when the clip map has no usable clip for it. */
export const STATE_FALLBACK: Partial<Record<FighterStateName, FighterStateName>> = {
  walk: 'idle',
  run: 'walk',
  jump: 'idle',
  attack: 'idle',
  block: 'idle',
  dodge: 'walk',
  hitstun: 'idle',
  knockdown: 'hitstun',
  getup: 'idle',
  grab: 'idle',
  held: 'hitstun',
}

/** States whose clip plays once and holds its last frame instead of looping. */
export const ONE_SHOT_STATES: ReadonlySet<FighterStateName> = new Set<FighterStateName>([
  'attack',
  'jump',
  'hitstun',
  'knockdown',
  'getup',
  'dead',
])

export interface ResolvedClip {
  name: string
  speed: number
  loop: boolean
  /** Seconds into the clip to start at. */
  from: number
}

const resolved = (ref: ClipRef, loop: boolean): ResolvedClip =>
  typeof ref === 'string' ? { name: ref, speed: 1, loop, from: 0 } : { name: ref.name, speed: ref.speed ?? 1, loop, from: ref.from ?? 0 }

const clipName = (ref: ClipRef) => (typeof ref === 'string' ? ref : ref.name)

/**
 * The clip to play for `state`, following fallbacks until a mapped clip that
 * exists in `available` is found. Returns null when nothing matches (the model
 * then keeps its bind pose or current clip).
 */
export const resolveClip = (
  state: FighterStateName,
  clips: ClipMap,
  available: ReadonlySet<string>
): ResolvedClip | null => {
  const seen = new Set<FighterStateName>()
  let s: FighterStateName | undefined = state
  while (s && !seen.has(s)) {
    seen.add(s)
    const ref = clips[s]
    if (ref !== undefined) {
      // Looping follows the state whose clip was found: an attack that falls
      // back to the idle clip loops it like idle.
      if (available.has(clipName(ref))) return resolved(ref, !ONE_SHOT_STATES.has(s))
    }
    s = STATE_FALLBACK[s]
  }
  return null
}

/**
 * Like `resolveClip`, but an attack plays its move's own clip (once) when the
 * model has it, so each move in a combo can look different. The model's own clip
 * for the move (`moveClips`) wins over the move's.
 */
export const resolveFighterClip = (
  state: FighterStateName,
  /** Best first: the model's clip for the move, then the move's own. */
  moveClips: readonly (ClipRef | undefined)[],
  clips: ClipMap,
  available: ReadonlySet<string>
): ResolvedClip | null => {
  if (state === 'attack') {
    const own = moveClips.find((c) => c !== undefined && available.has(clipName(c)))
    if (own !== undefined) return resolved(own, false)
  }
  return resolveClip(state, clips, available)
}
