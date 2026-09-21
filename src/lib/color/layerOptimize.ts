import type { FilamentId, FilamentProfile, Rgb } from './filaments'
import { FILAMENT_IDS } from './filaments'
import { deltaE, predictStackColor } from './forwardModel'
import type { CellSolveResult } from './stackSolver'

/**
 * Reorder layers above Z0 to improve global filament coherence (fewer swaps),
 * without changing each cell's locked first-layer filament.
 */
export function optimizeLayerSwaps(
  cells: CellSolveResult[],
  filaments: Record<FilamentId, FilamentProfile>,
  whiteBackingLayers: number,
  maxDeltaEIncrease = 1.8,
): CellSolveResult[] {
  if (cells.length === 0) return cells
  const layers = cells[0].stack.length
  if (layers < 2) return cells

  // Global preferred order for upper layers: most used filaments first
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

  return cells.map((cell) => {
    const first = cell.stack[0]
    const rest = cell.stack.slice(1)

    // Sort rest to follow preferred global order while preserving multiset
    const sortedRest = [...rest].sort((a, b) => {
      return preferred.indexOf(a) - preferred.indexOf(b)
    })

    // Also try keeping original 2-instance structure if present
    const half = Math.floor(layers / 2)
    let candidateStacks: FilamentId[][] = [
      [first, ...sortedRest],
      cell.stack,
    ]

    if (layers === half * 2 && half > 1) {
      const motif = [first, ...sortedRest.slice(0, half - 1)]
      if (motif.length === half) {
        candidateStacks.push([...motif, ...motif])
      }
    }

    let best = cell
    let bestPenalty = Infinity

    for (const stack of candidateStacks) {
      if (stack[0] !== first) continue
      if (stack.length !== layers) continue
      const predicted = predictStackColor(stack, filaments, whiteBackingLayers)
      const targetProxy = cell.predicted
      const absolute = deltaE(predicted, targetProxy)
      if (absolute > maxDeltaEIncrease && absolute > cell.error + maxDeltaEIncrease) {
        continue
      }

      // Swap penalty: count transitions along Z
      let swaps = 0
      for (let z = 1; z < stack.length; z++) {
        if (stack[z] !== stack[z - 1]) swaps++
      }
      const penalty = absolute * 10 + swaps
      if (penalty < bestPenalty) {
        bestPenalty = penalty
        best = { stack, predicted, error: absolute }
      }
    }

    // Recompute error vs a better target estimate: keep original error field meaningful
    const predicted = predictStackColor(
      best.stack,
      filaments,
      whiteBackingLayers,
    )
    return {
      stack: best.stack,
      predicted,
      error: best.error,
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

// silence unused lint for Rgb if needed
export type { Rgb }
