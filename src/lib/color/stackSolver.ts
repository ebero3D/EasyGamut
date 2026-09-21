import type { FilamentId, FilamentProfile, Rgb } from './filaments'
import { MIX_FILAMENT_IDS } from './filaments'
import {
  type FirstLayerSettings,
  pickFirstLayerFilament,
} from './firstLayer'
import { deltaE, predictStackColor, rgbToLab } from './forwardModel'
import { LAYERS_PER_PATTERN } from '../settings'

export interface SolveOptions {
  mixLayers: number
  /** How many times the base color pattern is repeated (1–6) */
  patternRepeats: number
  whiteBackingLayers: number
  firstLayer: FirstLayerSettings
  filaments: Record<FilamentId, FilamentProfile>
  /** Kept for API compatibility; unused by the palette solver. */
  beamWidth?: number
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
  /** True when every count is divisible by patternRepeats (tileable motif). */
  motifFriendly: boolean
}

function emptyCounts(): Counts {
  return { cyan: 0, magenta: 0, yellow: 0, black: 0, white: 0 }
}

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

function isMotifFriendly(counts: Counts, repeats: number): boolean {
  if (repeats <= 1) return true
  for (const id of MIX_FILAMENT_IDS) {
    if (counts[id] % repeats !== 0) return false
  }
  return true
}

function buildPalette(
  layers: number,
  repeats: number,
  filaments: Record<FilamentId, FilamentProfile>,
): PaletteEntry[] {
  const combos = enumerateCounts(layers)
  const palette: PaletteEntry[] = new Array(combos.length)
  for (let i = 0; i < combos.length; i++) {
    const counts = combos[i]
    const stack = stackFromCounts(counts, null, layers, repeats)
    const predicted = predictStackColor(stack, filaments, {
      includeBackingReflector: false,
    })
    palette[i] = {
      counts,
      predicted,
      lab: rgbToLab(predicted),
      unique: uniqueFromCounts(counts),
      motifFriendly: isMotifFriendly(counts, repeats),
    }
  }
  return palette
}

/**
 * Build a printable stack from filament counts.
 * When `first` is set, slot 0 is locked to that filament (count must include ≥1).
 * Prefer a repeating motif when counts divide evenly by `repeats`.
 */
function stackFromCounts(
  counts: Counts,
  first: FilamentId | null,
  layers: number,
  repeats: number,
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

  const canMotif =
    first !== null &&
    repeats > 1 &&
    layers % repeats === 0 &&
    isMotifFriendly(counts, repeats)

  if (canMotif) {
    const motifLen = layers / repeats
    const motifCounts: Counts = emptyCounts()
    for (const id of MIX_FILAMENT_IDS) {
      motifCounts[id] = counts[id] / repeats
    }
    const motif = stackFromCounts(motifCounts, first, motifLen, 1)
    return Array.from({ length: repeats }, () => motif).flat()
  }

  // Group identical filaments after the locked first layer for fewer toolchanges.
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
  // Mild preference for fewer pigments (printability), but never enough to
  // drop a needed channel like magenta for a ~2.5 ΔE motif bonus.
  const complexity = Math.max(0, entry.unique - 3) * 0.2
  return de + complexity
}

function quantizeKey(rgb: Rgb): number {
  // 5 bits/channel → 32³ buckets; enough for near-duplicate pixels.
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
    if (s < bestScore - 1e-6) {
      bestScore = s
      best = entry
    } else if (best && Math.abs(s - bestScore) <= 1e-6) {
      // Tie-break only: prefer a tileable motif when color match is equal.
      if (entry.motifFriendly && !best.motifFriendly) {
        best = entry
      }
    }
  }
  if (!best) {
    // Should not happen: all-white / all-one-filament combos exist for any first.
    best = palette.find((e) => e.counts[first] >= 1) ?? palette[0]
  }
  return best
}

/**
 * Solve best translucent stack for one target color.
 * Slot 0 is locked by first-layer policy.
 * Mix layers may use any CMYBW filament; the separate white backing layers
 * are not part of this stack.
 */
export function solveCell(target: Rgb, opts: SolveOptions): CellSolveResult {
  const layers = opts.mixLayers
  const repeats = Math.max(1, Math.round(opts.patternRepeats || 1))
  const palette = buildPalette(layers, repeats, opts.filaments)
  const first = pickFirstLayerFilament(target, opts.filaments, opts.firstLayer)
  const entry = findBestEntry(target, first, palette)
  const stack = stackFromCounts(entry.counts, first, layers, repeats)
  const predicted = entry.predicted
  return {
    stack,
    predicted,
    target,
    error: deltaE(predicted, target),
  }
}

export function solveGrid(
  pixels: Rgb[],
  opts: SolveOptions,
  onProgress?: (done: number, total: number) => void,
): CellSolveResult[] {
  const layers = opts.mixLayers
  const repeats = Math.max(1, Math.round(opts.patternRepeats || 1))
  // Keep motif length helper available for callers / future UI; layers always
  // come from mixLayersFromRepeats so this stays consistent with settings.
  void (layers % repeats === 0 ? layers / repeats : LAYERS_PER_PATTERN)

  const palette = buildPalette(layers, repeats, opts.filaments)
  const out: CellSolveResult[] = new Array(pixels.length)
  const total = pixels.length
  // Cache by (quantized RGB, first filament) — first layer can differ for
  // similar colors under fixed policy, so key includes it.
  const cache = new Map<string, CellSolveResult>()

  for (let i = 0; i < total; i++) {
    const target = pixels[i]
    const first = pickFirstLayerFilament(target, opts.filaments, opts.firstLayer)
    const q = quantizeKey(target)
    const cacheKey = `${q}|${first}`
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
      const stack = stackFromCounts(entry.counts, first, layers, repeats)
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
