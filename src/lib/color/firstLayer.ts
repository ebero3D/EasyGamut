import type { FilamentId, FilamentProfile, Rgb } from './filaments'
import { MIX_FILAMENT_IDS } from './filaments'
import { deltaE } from './forwardModel'

export type FirstLayerPolicy = 'closest' | 'fixed'

export interface FirstLayerSettings {
  policy: FirstLayerPolicy
  /** Highest priority first — used when policy is `fixed` (mix filaments only) */
  priorityOrder: FilamentId[]
}

export const DEFAULT_FIRST_LAYER: FirstLayerSettings = {
  policy: 'closest',
  priorityOrder: [...MIX_FILAMENT_IDS],
}

export function closestFilament(
  target: Rgb,
  filaments: Record<FilamentId, FilamentProfile>,
  allowed: FilamentId[],
): FilamentId {
  let best = allowed[0] ?? 'cyan'
  let bestD = Infinity
  for (const id of allowed) {
    const d = deltaE(target, filaments[id].rgb)
    if (d < bestD) {
      bestD = d
      best = id
    }
  }
  return best
}

export function pickFirstLayerFilament(
  target: Rgb,
  filaments: Record<FilamentId, FilamentProfile>,
  settings: FirstLayerSettings,
  candidates?: FilamentId[],
): FilamentId {
  const pool = (candidates ?? MIX_FILAMENT_IDS).filter(
    (id) => id !== 'white' && filaments[id].allowOnFirstLayer,
  )
  const allowed = pool.length > 0 ? pool : [...MIX_FILAMENT_IDS]

  if (settings.policy === 'closest') {
    return closestFilament(target, filaments, allowed)
  }

  for (const id of settings.priorityOrder) {
    if (allowed.includes(id)) return id
  }
  return allowed[0]
}
