import type { FilamentId, FilamentProfile, Rgb } from './filaments'
import { MIX_FILAMENT_IDS } from './filaments'
import {
  type FirstLayerSettings,
  closestFilament,
} from './firstLayer'
import { deltaE, predictStackColor, rgbToLab } from './forwardModel'

export interface SolveOptions {
  /** Number of CMYBW mix layers (any filament counts summing to this). */
  mixLayers: number
  /** @deprecated Ignored for mix solving; kept for API compatibility. */
  backingLayers?: number
  /** @deprecated Alias for backingLayers. */
  blackBackingLayers?: number
  /** @deprecated Alias for backingLayers. */
  whiteBackingLayers?: number
  firstLayer: FirstLayerSettings
  filaments: Record<FilamentId, FilamentProfile>
  /** Kept for API compatibility; unused by the palette solver. */
  beamWidth?: number
  /** @deprecated Ignored — mixes are free across the full stack depth. */
  patternRepeats?: number
  /**
   * Grid width in pixels. When set (with height implied by pixels.length),
   * enables Lab error-diffusion dithering so discrete count steps break into
   * fine mixes instead of flat Voronoi blocks along gradients.
   */
  width?: number
  /**
   * Error-diffusion strength 0–1. Default 1 when `width` is set; 0 disables.
   */
  ditherStrength?: number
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
    }
  }
  return palette
}

/**
 * Build a printable stack from filament counts.
 * When `first` is set, slot 0 is locked to that filament (count must include ≥1).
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

function labHueDeg(a: number, b: number): number {
  return (Math.atan2(b, a) * 180) / Math.PI
}

/**
 * Rank palette entries for a target. Pure Lab ΔE is the base, then:
 * - Warm / skin hues (orange–yellow): penalize cyan and M>Y so high layer
 *   counts don’t settle on C+M pinks that read as magenta blotches.
 * - Near-neutrals: prefer less CMY ink so whites don’t dither full CMY speckles.
 * - Mild hue + a* overshoot terms keep neighbors from swinging toward magenta.
 */
function scoreEntry(
  targetLab: [number, number, number],
  entry: PaletteEntry,
  layers: number,
): { d: number; score: number } {
  const d = labDist(entry.lab, targetLab)
  const [tL, tA, tB] = targetLab
  const [, eA, eB] = entry.lab
  const chroma = Math.hypot(tA, tB)
  const th = labHueDeg(tA, tB)
  const eh = labHueDeg(eA, eB)
  let dh = Math.abs(eh - th)
  if (dh > 180) dh = 360 - dh

  const aOver = Math.max(0, eA - tA)
  const c = entry.counts
  const ink = c.cyan + c.magenta + c.yellow

  // Skin / orange / warm yellow locus in Lab hue.
  const warm = chroma > 6 && th > 18 && th < 78
  const cyanPen = warm ? c.cyan * (2.0 + layers * 0.08) : 0
  const myPen =
    warm && c.magenta > c.yellow ? (c.magenta - c.yellow) * 1.25 : 0

  // Low-chroma targets: chromatic ink is a worse match visually than a
  // slightly off grey/white, especially as layer counts rise.
  const neutPen =
    chroma < 5 ? ink * 2.4 : chroma < 9 ? ink * 0.85 : 0

  // Hue term weak near neutral (hue is unstable).
  const huePen = chroma < 6 ? 0 : dh * 0.28

  const score = d + huePen + aOver * 0.22 + cyanPen + myPen + neutPen
  void tL
  return { d, score }
}

function findBestTwo(
  targetLab: [number, number, number],
  palette: PaletteEntry[],
  layers: number,
): { best: PaletteEntry; second: PaletteEntry; dBest: number; dSecond: number } {
  let best: PaletteEntry = palette[0]
  let second: PaletteEntry = palette[0]
  let sBest = Infinity
  let sSecond = Infinity
  let dBest = Infinity
  let dSecond = Infinity
  let labBest: PaletteEntry = palette[0]
  let labBestD = Infinity
  for (const entry of palette) {
    const { d, score } = scoreEntry(targetLab, entry, layers)
    if (d < labBestD) {
      labBestD = d
      labBest = entry
    }
    if (score < sBest) {
      sSecond = sBest
      dSecond = dBest
      second = best
      sBest = score
      dBest = d
      best = entry
    } else if (score < sSecond) {
      sSecond = score
      dSecond = d
      second = entry
    }
  }
  // #region agent log
  if (
    layers >= 10 &&
    labBest !== best &&
    labBest.counts.cyan > best.counts.cyan &&
    Math.random() < 0.002
  ) {
    fetch('http://127.0.0.1:7387/ingest/a0139c57-d0b5-4e7b-bcfc-ddce40a08a3b', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Debug-Session-Id': 'acb2c3',
      },
      body: JSON.stringify({
        sessionId: 'acb2c3',
        runId: 'post-fix',
        hypothesisId: 'H3',
        location: 'stackSolver.ts:findBestTwo',
        message: 'warm scorer rejected higher-cyan Lab best',
        data: {
          layers,
          labBest: labBest.counts,
          scoredBest: best.counts,
          labBestD,
          scoredD: dBest,
        },
        timestamp: Date.now(),
      }),
    }).catch(() => {})
  }
  // #endregion
  return { best, second, dBest, dSecond }
}

/** 8×8 Bayer matrix thresholds in 0..1 */
const BAYER8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
].map((row) => row.map((v) => (v + 0.5) / 64))


/**
 * Choose first-layer filament from those actually used in the winning mix,
 * so we never force an extra wrong pigment just to satisfy bed policy.
 */
function firstFromCounts(
  target: Rgb,
  counts: Counts,
  filaments: Record<FilamentId, FilamentProfile>,
  settings: FirstLayerSettings,
): FilamentId {
  const used = MIX_FILAMENT_IDS.filter((id) => counts[id] > 0)
  if (used.length === 0) return 'white'
  const allowed = used.filter((id) => filaments[id].allowOnFirstLayer)
  const pool = allowed.length > 0 ? allowed : used
  if (settings.policy === 'fixed') {
    for (const id of settings.priorityOrder) {
      if (pool.includes(id)) return id
    }
  }
  return closestFilament(target, filaments, pool)
}

function colorKey(rgb: Rgb): number {
  // Full 8-bit key — no posterization from coarse quantization.
  return (rgb.r << 16) | (rgb.g << 8) | rgb.b
}

function clampLabChannel(n: number): number {
  // Lab L is 0–100; a/b roughly -128–128. Keep errors from exploding.
  return Math.min(80, Math.max(-80, n))
}

function entryToResult(
  target: Rgb,
  entry: PaletteEntry,
  filaments: Record<FilamentId, FilamentProfile>,
  firstLayer: FirstLayerSettings,
): CellSolveResult {
  const first = firstFromCounts(target, entry.counts, filaments, firstLayer)
  const stack = stackFromCounts(entry.counts, first)
  return {
    stack,
    predicted: entry.predicted,
    target,
    error: deltaE(entry.predicted, target),
  }
}

/**
 * Solve best translucent stack for one target color.
 * Color match is unconstrained; first-layer policy only arranges the stack.
 */
export function solveCell(target: Rgb, opts: SolveOptions): CellSolveResult {
  const layers = opts.mixLayers
  const palette = buildPalette(layers, opts.filaments)
  const { best } = findBestTwo(rgbToLab(target), palette, layers)
  return entryToResult(target, best, opts.filaments, opts.firstLayer)
}

/**
 * Solve best stacks for a pixel grid.
 * With `opts.width`, applies Lab error diffusion + ordered dither between
 * near-tied palette entries so gradients mix neighboring count combos
 * instead of locking into flat color bands.
 */
export function solveGrid(
  pixels: Rgb[],
  opts: SolveOptions,
  onProgress?: (done: number, total: number) => void,
): CellSolveResult[] {
  const layers = opts.mixLayers
  const palette = buildPalette(layers, opts.filaments)
  const out: CellSolveResult[] = new Array(pixels.length)
  const total = pixels.length
  const width = opts.width && opts.width > 0 ? opts.width : 0
  const height = width > 0 ? Math.floor(total / width) : 0
  const canDither = width > 0 && height > 0 && width * height === total
  const strength =
    opts.ditherStrength != null
      ? Math.min(1, Math.max(0, opts.ditherStrength))
      : canDither
        ? 1
        : 0

  if (!canDither || strength <= 0) {
    const cache = new Map<number, CellSolveResult>()
    for (let i = 0; i < total; i++) {
      const target = pixels[i]
      const key = colorKey(target)
      const hit = cache.get(key)
      if (hit) {
        out[i] = {
          stack: hit.stack,
          predicted: hit.predicted,
          target,
          error: hit.error,
        }
      } else {
        const { best } = findBestTwo(rgbToLab(target), palette, layers)
        const result = entryToResult(
          target,
          best,
          opts.filaments,
          opts.firstLayer,
        )
        cache.set(key, result)
        out[i] = result
      }
      if (onProgress && (i % 256 === 0 || i === total - 1)) {
        onProgress(i + 1, total)
      }
    }
    return out
  }

  const errL = new Float32Array(total)
  const errA = new Float32Array(total)
  const errB = new Float32Array(total)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const target = pixels[i]
      const [tL, tA, tB] = rgbToLab(target)
      const adjLab: [number, number, number] = [
        tL + errL[i] * strength,
        tA + errA[i] * strength,
        tB + errB[i] * strength,
      ]
      const { best, second, dBest, dSecond } = findBestTwo(
        adjLab,
        palette,
        layers,
      )

      // Continuity: when best/second are close to the target, prefer the one
      // nearer the left (or above) neighbor so M+C↔M+Y axis swaps don't paint
      // a hard vertical edge across a smooth hue ramp.
      let chosen = best
      const tieGap = dSecond - dBest
      if (second !== best && tieGap < 10 && dSecond < Infinity) {
        const prev =
          x > 0 ? out[i - 1] : y > 0 ? out[(y - 1) * width + x] : null
        if (prev) {
          const prevLab = rgbToLab(prev.predicted)
          const dBestN = labDist(best.lab, prevLab)
          const dSecondN = labDist(second.lab, prevLab)
          // Only override when second is clearly more continuous and still
          // a competitive match to the (error-adjusted) target.
          if (dSecondN + 3 < dBestN && dSecond < dBest + 8) {
            chosen = second
          }
        }
        // Ordered dither for remaining near-ties
        if (chosen === best && tieGap < 6 && strength > 0) {
          const share = dBest / Math.max(1e-6, dBest + dSecond)
          const thr = BAYER8[y & 7][x & 7]
          if (thr < share * strength) chosen = second
        }
      }

      const result = entryToResult(
        target,
        chosen,
        opts.filaments,
        opts.firstLayer,
      )
      out[i] = result

      const eL = clampLabChannel(adjLab[0] - chosen.lab[0])
      const eA = clampLabChannel(adjLab[1] - chosen.lab[1])
      const eB = clampLabChannel(adjLab[2] - chosen.lab[2])

      const diffuse = (nx: number, ny: number, w: number) => {
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) return
        const j = ny * width + nx
        errL[j] += eL * w
        errA[j] += eA * w
        errB[j] += eB * w
      }
      if (height === 1) {
        // 1D row: carry full residual forward (FS below-neighbors are OOB)
        diffuse(x + 1, y, 1)
      } else {
        diffuse(x + 1, y, 7 / 16)
        diffuse(x - 1, y + 1, 3 / 16)
        diffuse(x, y + 1, 5 / 16)
        diffuse(x + 1, y + 1, 1 / 16)
      }

      if (onProgress && (i % 256 === 0 || i === total - 1)) {
        onProgress(i + 1, total)
      }
    }
  }
  return out
}
