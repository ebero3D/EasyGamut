import type { FilamentId, FilamentProfile, Rgb } from './filaments'
import { FILAMENT_IDS } from './filaments'
import {
  type FirstLayerSettings,
  pickFirstLayerFilament,
} from './firstLayer'
import { deltaE, predictStackColor } from './forwardModel'

export interface SolveOptions {
  mixLayers: number
  whiteBackingLayers: number
  firstLayer: FirstLayerSettings
  filaments: Record<FilamentId, FilamentProfile>
  /** Beam width for search */
  beamWidth?: number
}

export interface CellSolveResult {
  stack: FilamentId[]
  predicted: Rgb
  target: Rgb
  error: number
}

interface BeamNode {
  stack: FilamentId[]
  error: number
}

function uniqueCount(stack: FilamentId[]): number {
  return new Set(stack).size
}

function scoreStack(
  stack: FilamentId[],
  target: Rgb,
  opts: SolveOptions,
): number {
  const predicted = predictStackColor(
    stack,
    opts.filaments,
    opts.whiteBackingLayers,
  )
  const de = deltaE(predicted, target)
  // Mild preference for fewer unique filaments, but allow up to 5
  const complexity = Math.max(0, uniqueCount(stack) - 3) * 0.35
  return de + complexity
}

function tryMotifRepeat(
  target: Rgb,
  first: FilamentId,
  opts: SolveOptions,
  half: number,
): CellSolveResult | null {
  if (half < 1 || opts.mixLayers !== half * 2) return null

  const beam = opts.beamWidth ?? 10
  let nodes: BeamNode[] = [{ stack: [first], error: 0 }]

  for (let depth = 1; depth < half; depth++) {
    const next: BeamNode[] = []
    for (const node of nodes) {
      for (const id of FILAMENT_IDS) {
        const stack = [...node.stack, id]
        const error = scoreStack(stack, target, {
          ...opts,
          mixLayers: half,
        })
        // Temporary score using doubled preview
        const doubled = [...stack, ...stack]
        const fullErr = scoreStack(doubled, target, opts)
        next.push({ stack, error: fullErr * 0.7 + error * 0.3 })
      }
    }
    next.sort((a, b) => a.error - b.error)
    nodes = next.slice(0, beam)
  }

  if (nodes.length === 0) return null
  const bestMotif = nodes[0].stack
  const stack = [...bestMotif, ...bestMotif]
  const predicted = predictStackColor(
    stack,
    opts.filaments,
    opts.whiteBackingLayers,
  )
  return { stack, predicted, target, error: deltaE(predicted, target) }
}

/**
 * Solve best translucent stack for one target color.
 * Slot 0 is locked by first-layer policy.
 */
export function solveCell(target: Rgb, opts: SolveOptions): CellSolveResult {
  const first = pickFirstLayerFilament(target, opts.filaments, opts.firstLayer)
  const beam = opts.beamWidth ?? 12
  const layers = opts.mixLayers

  // Prefer 2-instance motif when mixLayers is even
  const half = layers / 2
  const motif =
    layers % 2 === 0 ? tryMotifRepeat(target, first, opts, half) : null

  let nodes: BeamNode[] = [{ stack: [first], error: 0 }]

  for (let depth = 1; depth < layers; depth++) {
    const next: BeamNode[] = []
    for (const node of nodes) {
      for (const id of FILAMENT_IDS) {
        const stack = [...node.stack, id]
        // Partial stacks: pad with white for scoring stability
        const padded = [
          ...stack,
          ...Array.from({ length: layers - stack.length }, () => 'white' as FilamentId),
        ]
        const error = scoreStack(padded, target, opts)
        next.push({ stack, error })
      }
    }
    next.sort((a, b) => a.error - b.error)
    nodes = next.slice(0, beam)
  }

  nodes.sort((a, b) => a.error - b.error)
  const best = nodes[0]
  const predicted = predictStackColor(
    best.stack,
    opts.filaments,
    opts.whiteBackingLayers,
  )
  const unconstrained: CellSolveResult = {
    stack: best.stack,
    predicted,
    target,
    error: deltaE(predicted, target),
  }

  // Prefer motif repeat if within epsilon
  if (motif && motif.error <= unconstrained.error + 2.5) {
    return motif
  }
  return unconstrained
}

export function solveGrid(
  pixels: Rgb[],
  opts: SolveOptions,
  onProgress?: (done: number, total: number) => void,
): CellSolveResult[] {
  const out: CellSolveResult[] = new Array(pixels.length)
  const total = pixels.length
  for (let i = 0; i < total; i++) {
    out[i] = solveCell(pixels[i], opts)
    if (onProgress && (i % 64 === 0 || i === total - 1)) {
      onProgress(i + 1, total)
    }
  }
  return out
}
