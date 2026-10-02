/// <reference lib="webworker" />
import { optimizeLayerSwaps } from '../lib/color/layerOptimize'
import type { FilamentId, FilamentProfile, Rgb } from '../lib/color/filaments'
import type { FirstLayerSettings } from '../lib/color/firstLayer'
import { consolidateCellStacks } from '../lib/geometry/consolidate'
import { solveGrid, type CellSolveResult } from '../lib/color/stackSolver'
import { capUniqueOutputColors } from '../lib/color/limitOutputColors'
import { MIN_PRINTABLE_FEATURE_MM } from '../lib/image/loadImage'
import { quantizePixels } from '../lib/image/quantize'
import { regionizeQuantizedImage } from '../lib/image/regions'

export interface WorkerRequest {
  type: 'solve'
  pixels: Rgb[]
  /** Grid width — enables error-diffusion dithering across the sheet. */
  width: number
  /** Physical cell size in mm — drives min-feature island cleanup. */
  cellMm: number
  mixLayers: number
  backingLayers: number
  /** Smallest color island kept after solve (mm). */
  minColorPieceMm?: number
  /** Cap unique colors / enable vector region mode; 0 = pixel mode. */
  maxColors?: number
  /** Lift solve targets toward white (0–40). */
  printBrightness?: number
  firstLayer: FirstLayerSettings
  filaments: Record<FilamentId, FilamentProfile>
}

export interface WorkerProgress {
  type: 'progress'
  done: number
  total: number
}

export interface WorkerResult {
  type: 'result'
  cells: CellSolveResult[]
}

export interface WorkerError {
  type: 'error'
  message: string
}

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  try {
    const msg = ev.data
    if (msg.type !== 'solve') return

    const maxColors = msg.maxColors ?? 0
    const height = Math.max(1, Math.round(msg.pixels.length / msg.width))
    let pixels = msg.pixels

    if (maxColors > 0) {
      pixels = quantizePixels(pixels, maxColors)
      const minCells = Math.max(
        1,
        Math.round(
          Math.PI *
            ((msg.minColorPieceMm ?? MIN_PRINTABLE_FEATURE_MM) /
              (2 * Math.max(msg.cellMm, 1e-6))) **
              2,
        ),
      )
      const regionized = regionizeQuantizedImage(
        pixels,
        msg.width,
        height,
        minCells,
        2,
      )
      pixels = regionized.pixels
    }

    // Region / capped mode: no dither — keeps solid shapes.
    const ditherStrength = maxColors > 0 ? 0 : undefined

    const cells = solveGrid(
      pixels,
      {
        mixLayers: msg.mixLayers,
        backingLayers: msg.backingLayers,
        firstLayer: msg.firstLayer,
        filaments: msg.filaments,
        width: msg.width,
        ditherStrength,
        printBrightness: msg.printBrightness ?? 0,
      },
      (done, total) => {
        const progress: WorkerProgress = { type: 'progress', done, total }
        self.postMessage(progress)
      },
    )

    const optimized = optimizeLayerSwaps(
      cells,
      msg.filaments,
      msg.backingLayers,
    )

    // In region mode, skip speck-consolidate (regions are already cleaned);
    // still run a light pass when pixel mode.
    const consolidated =
      maxColors > 0
        ? optimized
        : consolidateCellStacks(
            optimized,
            msg.width,
            height,
            msg.cellMm,
            msg.filaments,
            msg.minColorPieceMm ?? MIN_PRINTABLE_FEATURE_MM,
          )

    const capped =
      maxColors > 0
        ? capUniqueOutputColors(consolidated, maxColors, msg.filaments)
        : consolidated

    const result: WorkerResult = { type: 'result', cells: capped }
    self.postMessage(result)
  } catch (err) {
    const error: WorkerError = {
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    }
    self.postMessage(error)
  }
}
