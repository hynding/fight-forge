import type { Object3D } from 'three'
import type { FighterRuntime } from '../sim/fighter'

/**
 * The bone each fighter holds a weapon at, for models that name one
 * (`weaponBone`). GltfModel fills it; HeldWeapons reads the bone's world
 * position. Only for show: nothing in the sim reads it.
 */
export const weaponHands = new WeakMap<FighterRuntime, Object3D>()
