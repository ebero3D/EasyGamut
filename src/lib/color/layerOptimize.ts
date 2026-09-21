import type { FilamentId, FilamentProfile, Rgb } from './filaments'
import { FILAMENT_IDS } from './filaments'
import type { CellSolveResult } from './stackSolver'

/**
 * Reorder layers above Z0 to improve global filament coherence (fewer swaps),
 * without changing each cell's locked first-layer filament.
 *
 * Prediction is order-independent, so rearranging a multiset never changes
 * the Expected color — we only pick a print-friendlier sequence.
 */
export function optimizeLayerSwaps(
  cells: CellSolveResult[],
  _filaments: Record<FilamentId, FilamentProfile>,
  _whiteBackingLayers: number,
  _maxDeltaEIncrease = 1.8,
): CellSolveResult[] {
  if (cells.length === 0) return cells
  const layers = cells[0].stack.length
  if (layers < 2) return cells

  const usage = new Map<FilamentId, number>()
  for (const id of FILAMENT_IDS) usage.set(id, 0)
  for (const cell of cells) {
    for (let z = 1; z < layers; z++) {
      usage.set(cell.stack[z], (usage.get(cell.stack[z]) ?? 0) + 1)
    }
  }
  const preferred = [...FILAMENT_IDS].sort(
    (a, b) => (usage.get(b) ?? 0) - (usage.get(a) ?? 0),
  )
  const preferredIndex = new Map<FilamentId, number>()
  for (let i = 0; i < preferred.length; i++) {
    preferredIndex.set(preferred[i], i)
  }

  return cells.map((cell) => {
    const first = cell.stack[0]
    const rest = cell.stack.slice(1)
    const sortedRest = [...rest].sort(
      (a, b) => (preferredIndex.get(a) ?? 0) - (preferredIndex.get(b) ?? 0),
    )

    const candidates: FilamentId[][] = [
      [first, ...sortedRest],
      cell.stack,
    ]

    const half = Math.floor(layers / 2)
    if (layers === half * 2 && half > 1) {
      const motif = [first, ...sortedRest.slice(0, half - 1)]
      if (motif.length === half) {
        candidates.push([...motif, ...motif])
      }
    }

    let bestStack = cell.stack
    let bestPenalty = Infinity

    for (const stack of candidates) {
      if (stack[0] !== first || stack.length !== layers) continue
      let swaps = 0
      for (let z = 1; z < stack.length; z++) {
        if (stack[z] !== stack[z - 1]) swaps++
      }
      if (swaps < bestPenalty) {
        bestPenalty = swaps
        bestStack = stack
      }
    }

    return {
      stack: bestStack,
      predicted: cell.predicted,
      target: cell.target,
      error: cell.error,
    }
  })
}

/** Count filament changes between consecutive layers across the grid (heuristic). */
export function estimateSwapPressure(
  cells: CellSolveResult[],
  width: number,
  height: number,
): number {
  if (cells.length === 0) return 0
  const layers = cells[0].stack.length
  let pressure = 0

  for (let z = 0; z < layers; z++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x
        if (x + 1 < width) {
          const j = y * width + (x + 1)
          if (cells[i].stack[z] !== cells[j].stack[z]) pressure++
        }
        if (y + 1 < height) {
          const j = (y + 1) * width + x
          if (cells[i].stack[z] !== cells[j].stack[z]) pressure++
        }
      }
    }
  }
  return pressure
}

export type { Rgb }
