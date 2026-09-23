/// <reference lib="webworker" />
import { optimizeLayerSwaps } from '../lib/color/layerOptimize'
import type { FilamentId, FilamentProfile, Rgb } from '../lib/color/filaments'
import type { FirstLayerSettings } from '../lib/color/firstLayer'
import { consolidateCellStacks } from '../lib/geometry/consolidate'
import { solveGrid, type CellSolveResult } from '../lib/color/stackSolver'
import { MIN_PRINTABLE_FEATURE_MM } from '../lib/image/loadImage'
import { quantizePixels } from '../lib/image/quantize'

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
  /** Cap unique colors before solve; 0 = off. */
  maxColors?: number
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
    const pixels =
      maxColors > 0 ? quantizePixels(msg.pixels, maxColors) : msg.pixels
    // Quantized images look cleaner without full error-diffusion blur.
    const ditherStrength = maxColors > 0 ? 0.2 : undefined

    const cells = solveGrid(
      pixels,
      {
        mixLayers: msg.mixLayers,
        backingLayers: msg.backingLayers,
        firstLayer: msg.firstLayer,
        filaments: msg.filaments,
        width: msg.width,
        ditherStrength,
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

    const height = Math.max(1, Math.round(msg.pixels.length / msg.width))
    const consolidated = consolidateCellStacks(
      optimized,
      msg.width,
      height,
      msg.cellMm,
      msg.filaments,
      msg.minColorPieceMm ?? MIN_PRINTABLE_FEATURE_MM,
    )

    const result: WorkerResult = { type: 'result', cells: consolidated }
    self.postMessage(result)
  } catch (err) {
    const error: WorkerError = {
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    }
    self.postMessage(error)
  }
}
