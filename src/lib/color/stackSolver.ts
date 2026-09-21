import type { FilamentId, FilamentProfile, Rgb } from './filaments'
import { MIX_FILAMENT_IDS } from './filaments'
import {
  type FirstLayerSettings,
  pickFirstLayerFilament,
} from './firstLayer'
import { deltaE, predictStackColor, rgbToLab } from './forwardModel'

export interface SolveOptions {
  /** Number of CMYBW mix layers (any filament counts summing to this). */
  mixLayers: number
  whiteBackingLayers: number
  firstLayer: FirstLayerSettings
  filaments: Record<FilamentId, FilamentProfile>
  /** Kept for API compatibility; unused by the palette solver. */
  beamWidth?: number
  /** @deprecated Ignored — mixes are free across the full stack depth. */
  patternRepeats?: number
}

export interface CellSolveResult {
  stack: FilamentId[]
  predicted: Rgb
  target: Rgb
  error: number
}

type Counts = Record<FilamentId, number>

interface PaletteEntry {
  counts: Counts
  predicted: Rgb
  lab: [number, number, number]
  unique: number
}

function emptyCounts(): Counts {
  return { cyan: 0, magenta: 0, yellow: 0, black: 0, white: 0 }
}

/** All non-negative integer solutions to c+m+y+k+w = layers. */
function enumerateCounts(layers: number): Counts[] {
  const out: Counts[] = []
  const ids = MIX_FILAMENT_IDS
  function rec(i: number, remaining: number, cur: Counts) {
    if (i === ids.length - 1) {
      cur[ids[i]] = remaining
      out.push({ ...cur })
      return
    }
    for (let n = 0; n <= remaining; n++) {
      cur[ids[i]] = n
      rec(i + 1, remaining - n, cur)
    }
  }
  rec(0, layers, emptyCounts())
  return out
}

function uniqueFromCounts(counts: Counts): number {
  let n = 0
  for (const id of MIX_FILAMENT_IDS) {
    if (counts[id] > 0) n++
  }
  return n
}

function buildPalette(
  layers: number,
  filaments: Record<FilamentId, FilamentProfile>,
): PaletteEntry[] {
  const combos = enumerateCounts(layers)
  const palette: PaletteEntry[] = new Array(combos.length)
  for (let i = 0; i < combos.length; i++) {
    const counts = combos[i]
    const stack = stackFromCounts(counts, null)
    const predicted = predictStackColor(stack, filaments, {
      includeBackingReflector: false,
    })
    palette[i] = {
      counts,
      predicted,
      lab: rgbToLab(predicted),
      unique: uniqueFromCounts(counts),
    }
  }
  return palette
}

/**
 * Build a printable stack from filament counts.
 * When `first` is set, slot 0 is locked to that filament (count must include ≥1).
 * Remaining layers are grouped by filament for fewer toolchanges.
 */
function stackFromCounts(
  counts: Counts,
  first: FilamentId | null,
): FilamentId[] {
  const rem: Counts = { ...counts }
  if (first) {
    if (rem[first] < 1) {
      throw new Error(`stackFromCounts: missing first filament ${first}`)
    }
    rem[first] -= 1
  }

  const order: FilamentId[] = first
    ? [first, ...MIX_FILAMENT_IDS.filter((id) => id !== first)]
    : [...MIX_FILAMENT_IDS]

  const rest: FilamentId[] = []
  for (const id of order) {
    for (let i = 0; i < rem[id]; i++) rest.push(id)
  }
  return first ? [first, ...rest] : rest
}

function labDist(
  a: [number, number, number],
  b: [number, number, number],
): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

function scoreEntry(
  entry: PaletteEntry,
  targetLab: [number, number, number],
): number {
  const de = labDist(entry.lab, targetLab)
  // Mild preference for fewer pigments (printability), not enough to drop a
  // needed channel for a large ΔE bonus.
  const complexity = Math.max(0, entry.unique - 3) * 0.2
  return de + complexity
}

function quantizeKey(rgb: Rgb): number {
  return ((rgb.r >> 3) << 10) | ((rgb.g >> 3) << 5) | (rgb.b >> 3)
}

function findBestEntry(
  target: Rgb,
  first: FilamentId,
  palette: PaletteEntry[],
): PaletteEntry {
  const targetLab = rgbToLab(target)
  let best: PaletteEntry | null = null
  let bestScore = Infinity
  for (const entry of palette) {
    if (entry.counts[first] < 1) continue
    const s = scoreEntry(entry, targetLab)
    if (s < bestScore) {
      bestScore = s
      best = entry
    }
  }
  if (!best) {
    best = palette.find((e) => e.counts[first] >= 1) ?? palette[0]
  }
  return best
}

/**
 * Solve best translucent stack for one target color.
 * Slot 0 is locked by first-layer policy.
 * Mix layers may use any CMYBW filament counts summing to mixLayers.
 */
export function solveCell(target: Rgb, opts: SolveOptions): CellSolveResult {
  const layers = opts.mixLayers
  const palette = buildPalette(layers, opts.filaments)
  const first = pickFirstLayerFilament(target, opts.filaments, opts.firstLayer)
  const entry = findBestEntry(target, first, palette)
  const stack = stackFromCounts(entry.counts, first)
  return {
    stack,
    predicted: entry.predicted,
    target,
    error: deltaE(entry.predicted, target),
  }
}

export function solveGrid(
  pixels: Rgb[],
  opts: SolveOptions,
  onProgress?: (done: number, total: number) => void,
): CellSolveResult[] {
  const layers = opts.mixLayers
  const palette = buildPalette(layers, opts.filaments)
  const out: CellSolveResult[] = new Array(pixels.length)
  const total = pixels.length
  const cache = new Map<string, CellSolveResult>()

  for (let i = 0; i < total; i++) {
    const target = pixels[i]
    const first = pickFirstLayerFilament(target, opts.filaments, opts.firstLayer)
    const cacheKey = `${quantizeKey(target)}|${first}`
    const hit = cache.get(cacheKey)
    if (hit) {
      out[i] = {
        stack: hit.stack,
        predicted: hit.predicted,
        target,
        error: hit.error,
      }
    } else {
      const entry = findBestEntry(target, first, palette)
      const stack = stackFromCounts(entry.counts, first)
      const error = deltaE(entry.predicted, target)
      const result: CellSolveResult = {
        stack,
        predicted: entry.predicted,
        target,
        error,
      }
      cache.set(cacheKey, result)
      out[i] = result
    }
    if (onProgress && (i % 256 === 0 || i === total - 1)) {
      onProgress(i + 1, total)
    }
  }
  return out
}
