import type { FilamentId, FilamentProfile, Rgb } from './filaments'
import { MIX_FILAMENT_IDS } from './filaments'
import {
  type FirstLayerSettings,
  pickFirstLayerFilament,
} from './firstLayer'
import { deltaE, predictStackColor } from './forwardModel'
import { LAYERS_PER_PATTERN } from '../settings'

export interface SolveOptions {
  mixLayers: number
  /** How many times the base color pattern is repeated (1–6) */
  patternRepeats: number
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
  const predicted = predictStackColor(stack, opts.filaments, {
    includeBackingReflector: false,
  })
  const de = deltaE(predicted, target)
  const complexity = Math.max(0, uniqueCount(stack) - 3) * 0.35
  return de + complexity
}

function tryMotifRepeat(
  target: Rgb,
  first: FilamentId,
  opts: SolveOptions,
  motifLen: number,
  repeats: number,
): CellSolveResult | null {
  if (motifLen < 1 || repeats < 1) return null
  if (opts.mixLayers !== motifLen * repeats) return null

  const beam = opts.beamWidth ?? 10
  let nodes: BeamNode[] = [{ stack: [first], error: 0 }]

  for (let depth = 1; depth < motifLen; depth++) {
    const next: BeamNode[] = []
    for (const node of nodes) {
      for (const id of MIX_FILAMENT_IDS) {
        const stack = [...node.stack, id]
        const repeated = Array.from({ length: repeats }, () => stack).flat()
        const fullErr = scoreStack(repeated, target, opts)
        next.push({ stack, error: fullErr })
      }
    }
    next.sort((a, b) => a.error - b.error)
    nodes = next.slice(0, beam)
  }

  if (nodes.length === 0) return null
  const bestMotif = nodes[0].stack
  const stack = Array.from({ length: repeats }, () => bestMotif).flat()
  const predicted = predictStackColor(stack, opts.filaments, {
    includeBackingReflector: false,
  })
  return { stack, predicted, target, error: deltaE(predicted, target) }
}

/**
 * Solve best translucent stack for one target color.
 * Slot 0 is locked by first-layer policy.
 * Mix layers may use any CMYBW filament; the separate white backing layers
 * are not part of this stack.
 */
export function solveCell(target: Rgb, opts: SolveOptions): CellSolveResult {
  const first = pickFirstLayerFilament(target, opts.filaments, opts.firstLayer)
  const beam = opts.beamWidth ?? 12
  const layers = opts.mixLayers
  const repeats = Math.max(1, Math.round(opts.patternRepeats || 1))
  const motifLen =
    layers % repeats === 0 ? layers / repeats : LAYERS_PER_PATTERN

  const motif =
    motifLen * repeats === layers
      ? tryMotifRepeat(target, first, opts, motifLen, repeats)
      : null

  let nodes: BeamNode[] = [{ stack: [first], error: 0 }]

  for (let depth = 1; depth < layers; depth++) {
    const next: BeamNode[] = []
    for (const node of nodes) {
      for (const id of MIX_FILAMENT_IDS) {
        const stack = [...node.stack, id]
        const pad = stack[stack.length - 1] ?? 'black'
        const padded = [
          ...stack,
          ...Array.from({ length: layers - stack.length }, () => pad),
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
  const predicted = predictStackColor(best.stack, opts.filaments, {
    includeBackingReflector: false,
  })
  const unconstrained: CellSolveResult = {
    stack: best.stack,
    predicted,
    target,
    error: deltaE(predicted, target),
  }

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
