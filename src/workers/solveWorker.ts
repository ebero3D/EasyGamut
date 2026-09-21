/// <reference lib="webworker" />
import { optimizeLayerSwaps } from '../lib/color/layerOptimize'
import type { FilamentId, FilamentProfile, Rgb } from '../lib/color/filaments'
import type { FirstLayerSettings } from '../lib/color/firstLayer'
import { solveGrid, type CellSolveResult } from '../lib/color/stackSolver'

export interface WorkerRequest {
  type: 'solve'
  pixels: Rgb[]
  /** Grid width — enables error-diffusion dithering across the sheet. */
  width: number
  mixLayers: number
  whiteBackingLayers: number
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

    const cells = solveGrid(
      msg.pixels,
      {
        mixLayers: msg.mixLayers,
        whiteBackingLayers: msg.whiteBackingLayers,
        firstLayer: msg.firstLayer,
        filaments: msg.filaments,
        width: msg.width,
      },
      (done, total) => {
        const progress: WorkerProgress = { type: 'progress', done, total }
        self.postMessage(progress)
      },
    )

    const optimized = optimizeLayerSwaps(
      cells,
      msg.filaments,
      msg.whiteBackingLayers,
    )

    const result: WorkerResult = { type: 'result', cells: optimized }
    self.postMessage(result)
  } catch (err) {
    const error: WorkerError = {
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    }
    self.postMessage(error)
  }
}
