// Knocked-out enemies: the store removes a beaten enemy at once, and its body
// flies back, hits the floor, bounces, slides to a stop and fades. Purely for
// show: nothing collides with a fallen body or reads it for gameplay. This is
// the pure part; the scene's `FeelState` holds the list, and `Fallen.tsx`
// steps and draws it.

import type { Bounds } from './stage'

export interface KoSettings {
  enabled: boolean
  /** Speed backward and upward a beaten enemy leaves with, at least; a harder hit sends it further. */
  launch: { x: number; y: number }
  /** A knockout's hit-stop (seconds) and shake, at least. */
  hitStop: number
  shake: number
  /** Seconds a body lies still before it fades, and how long the fade takes. */
  rest: number
  fade: number
}

export interface Fallen {
  id: string
  /** Enemy type id: which model to draw. */
  type: string
  color: string
  x: number
  y: number
  z: number
  vx: number
  vy: number
  /** Which way it faces (±1). */
  facing: number
  /** Height of its centre when it lies on the floor. */
  floorY: number
  /** Times it has hit the floor. */
  bounces: number
  /** Seconds since it came to rest; null while it's moving. */
  still: number | null
}

/** More bodies than this and the oldest go first, so a crowd's knockouts stay cheap to draw. */
export const MAX_FALLEN = 12

const BOUNCE = 0.35
/** Slower than this on landing, a body stops bouncing. */
const MIN_BOUNCE_SPEED = 1.5
/** Slide friction: speed multiplier per 60 Hz step on the floor. */
const SLIDE = 0.86
const STOPPED = 0.15

export interface KoLaunch {
  id: string
  type: string
  color: string
  at: { x: number; y: number; z: number }
  /** Knockback direction along X (±1). */
  dirX: number
  /** The hit's own knockback speeds. */
  knockback: { x: number; y: number }
  facing: number
  floorY: number
}

/** The body as it leaves the fight: at least the KO launch speed, more from a harder hit. */
export const launchFallen = (l: KoLaunch, s: KoSettings): Fallen => ({
  id: l.id,
  type: l.type,
  color: l.color,
  x: l.at.x,
  y: Math.max(l.at.y, l.floorY),
  z: l.at.z,
  vx: l.dirX * Math.max(Math.abs(l.knockback.x), s.launch.x),
  vy: Math.max(l.knockback.y, s.launch.y),
  facing: l.facing,
  floorY: l.floorY,
  bounces: 0,
  still: null,
})

/** Adds a body, dropping the oldest past `MAX_FALLEN`. */
export const addFallen = (list: readonly Fallen[], body: Fallen): Fallen[] => [...list, body].slice(-MAX_FALLEN)

/** Moves a body by `dt`; true on the step it first hits the floor. Mutates it. */
export const stepFallen = (f: Fallen, dt: number, gravity: number, bounds: Bounds): boolean => {
  if (f.still !== null) {
    f.still += dt
    return false
  }
  f.vy += gravity * dt
  f.x = Math.min(bounds.maxX, Math.max(bounds.minX, f.x + f.vx * dt))
  f.y += f.vy * dt
  if (f.y > f.floorY) return false
  f.y = f.floorY
  f.vx *= Math.pow(SLIDE, dt * 60)
  const landed = f.vy < -MIN_BOUNCE_SPEED
  const first = landed && f.bounces === 0
  if (landed) f.bounces++
  f.vy = first ? -f.vy * BOUNCE : 0
  if (f.vy === 0 && Math.abs(f.vx) < STOPPED) {
    f.vx = 0
    f.still = 0
  }
  return first
}

/** 1 while it's solid, down to 0 as it fades. */
export const fallenOpacity = (f: Fallen, s: KoSettings): number => {
  if (f.still === null || f.still <= s.rest) return 1
  return s.fade > 0 ? Math.max(0, 1 - (f.still - s.rest) / s.fade) : 0
}

export const fallenGone = (f: Fallen, s: KoSettings): boolean => f.still !== null && f.still >= s.rest + s.fade
