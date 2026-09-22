import type { FilamentId, FilamentProfile } from '../color/filaments'
import { deltaE, predictStackColor } from '../color/forwardModel'
import type { CellSolveResult } from '../color/stackSolver'
import { MIN_PRINTABLE_FEATURE_MM } from '../image/loadImage'

/**
 * Absorb tiny same-filament islands per mix layer so the mesh/slicer is not
 * flooded with single-cell dots (dither speckles). Islands whose area is at or
 * below the printable feature circle are reassigned to the majority filament on
 * their border. Predicted colors are recomputed so Expected matches print.
 */
export function consolidateCellStacks(
  cells: CellSolveResult[],
  width: number,
  height: number,
  cellMm: number,
  filaments: Record<FilamentId, FilamentProfile>,
  minFeatureMm: number = MIN_PRINTABLE_FEATURE_MM,
): CellSolveResult[] {
  if (cells.length !== width * height || width < 1 || height < 1) return cells
  const layers = cells[0]?.stack?.length ?? 0
  if (layers < 1) return cells

  const cell = Math.max(cellMm, 1e-6)
  // Max island size (cells) ≈ area of a min-feature circle. Always at least 1
  // so isolated dither dots disappear even when cellMm ≈ minFeatureMm.
  const maxAbsorbCells = Math.max(
    1,
    Math.round(Math.PI * (minFeatureMm / (2 * cell)) ** 2),
  )

  const out: CellSolveResult[] = cells.map((c) => ({
    stack: c.stack.slice() as FilamentId[],
    predicted: { ...c.predicted },
    target: c.target,
    error: c.error,
  }))

  const ids: FilamentId[] = ['cyan', 'magenta', 'yellow', 'black', 'white']
  const idxOf = (id: FilamentId) => {
    const i = ids.indexOf(id)
    return i >= 0 ? i : 4
  }
  const visited = new Uint8Array(width * height)
  const queue = new Int32Array(width * height)
  const component = new Int32Array(width * height)

  // Two passes: absorbing a speck can leave a new singleton of a neighbor color.
  for (let pass = 0; pass < 2; pass++) {
    let changed = false
    for (let z = 0; z < layers; z++) {
      visited.fill(0)
      for (let start = 0; start < width * height; start++) {
        if (visited[start]) continue
        const fil = out[start].stack[z]
        if (!fil) continue

        let qh = 0
        let qt = 0
        queue[qt++] = start
        visited[start] = 1
        let compLen = 0
        component[compLen++] = start

        while (qh < qt) {
          const i = queue[qh++]
          const x = i % width
          const y = (i / width) | 0
          const tryN = (j: number) => {
            if (j < 0 || visited[j]) return
            if (out[j].stack[z] !== fil) return
            visited[j] = 1
            queue[qt++] = j
            component[compLen++] = j
          }
          if (x > 0) tryN(i - 1)
          if (x + 1 < width) tryN(i + 1)
          if (y > 0) tryN(i - width)
          if (y + 1 < height) tryN(i + width)
        }

        if (compLen > maxAbsorbCells) continue

        const votes = [0, 0, 0, 0, 0]
        let hasBorder = false
        for (let c = 0; c < compLen; c++) {
          const i = component[c]
          const x = i % width
          const y = (i / width) | 0
          const check = (j: number) => {
            if (j < 0) return
            const nf = out[j].stack[z]
            if (nf === fil) return
            hasBorder = true
            votes[idxOf(nf)]++
          }
          if (x > 0) check(i - 1)
          if (x + 1 < width) check(i + 1)
          if (y > 0) check(i - width)
          if (y + 1 < height) check(i + width)
        }
        if (!hasBorder) continue
        let bestIdx = 0
        for (let v = 1; v < 5; v++) if (votes[v] > votes[bestIdx]) bestIdx = v
        if (votes[bestIdx] === 0) continue
        const replacement = ids[bestIdx]
        for (let c = 0; c < compLen; c++) {
          out[component[c]].stack[z] = replacement
        }
        changed = true
      }
    }
    if (!changed) break
  }

  for (let i = 0; i < out.length; i++) {
    const a = out[i].stack
    const b = cells[i].stack
    let stackChanged = a.length !== b.length
    if (!stackChanged) {
      for (let z = 0; z < a.length; z++) {
        if (a[z] !== b[z]) {
          stackChanged = true
          break
        }
      }
    }
    if (!stackChanged) continue
    const predicted = predictStackColor(a, filaments)
    out[i] = {
      stack: a,
      predicted,
      target: out[i].target,
      error: deltaE(predicted, out[i].target),
    }
  }

  return out
}
