import type { FilamentId, FilamentProfile, Rgb } from '../color/filaments'
import { deltaE, predictStackColor, rgbToLab } from '../color/forwardModel'
import type { CellSolveResult } from '../color/stackSolver'

function predKey(rgb: Rgb): string {
  return `${rgb.r},${rgb.g},${rgb.b}`
}

function stackKey(stack: FilamentId[]): string {
  const c = { cyan: 0, magenta: 0, yellow: 0, black: 0, white: 0 }
  for (const id of stack) {
    if (id in c) c[id as keyof typeof c]++
  }
  return `${c.cyan},${c.magenta},${c.yellow},${c.black},${c.white}`
}

interface Cluster {
  key: string
  stack: FilamentId[]
  predicted: Rgb
  lab: [number, number, number]
  indices: number[]
}

/**
 * Force at most `maxColors` unique Expected-output colors by merging rare
 * stacks into the nearest (Lab) more common stack. Used after solve +
 * consolidate so the "unique output colors" badge respects the user cap.
 */
export function capUniqueOutputColors(
  cells: CellSolveResult[],
  maxColors: number,
  filaments: Record<FilamentId, FilamentProfile>,
): CellSolveResult[] {
  const limit = Math.floor(maxColors)
  if (limit <= 0 || cells.length === 0) return cells

  const out: CellSolveResult[] = cells.map((c) => ({
    stack: c.stack.slice() as FilamentId[],
    predicted: { ...c.predicted },
    target: c.target,
    error: c.error,
  }))

  const buildClusters = (): Map<string, Cluster> => {
    const map = new Map<string, Cluster>()
    for (let i = 0; i < out.length; i++) {
      const predicted = predictStackColor(out[i].stack, filaments)
      out[i].predicted = predicted
      out[i].error = deltaE(predicted, out[i].target)
      const key = predKey(predicted)
      const hit = map.get(key)
      if (hit) {
        hit.indices.push(i)
      } else {
        map.set(key, {
          key,
          stack: out[i].stack.slice() as FilamentId[],
          predicted,
          lab: rgbToLab(predicted),
          indices: [i],
        })
      }
    }
    return map
  }

  let clusters = buildClusters()
  if (clusters.size <= limit) return out

  // Prefer merging by stack multiset first so identical mixes stay unified,
  // then merge remaining predicted-color groups down to the limit.
  const byStack = new Map<string, Cluster>()
  for (const cluster of clusters.values()) {
    const sk = stackKey(cluster.stack)
    const hit = byStack.get(sk)
    if (!hit) {
      byStack.set(sk, {
        ...cluster,
        indices: [...cluster.indices],
      })
    } else {
      hit.indices.push(...cluster.indices)
    }
  }
  for (const cluster of byStack.values()) {
    for (const i of cluster.indices) {
      out[i].stack = cluster.stack.slice() as FilamentId[]
      out[i].predicted = { ...cluster.predicted }
      out[i].error = deltaE(cluster.predicted, out[i].target)
    }
  }
  clusters = buildClusters()
  if (clusters.size <= limit) return out

  while (clusters.size > limit) {
    let smallest: Cluster | null = null
    for (const c of clusters.values()) {
      if (!smallest || c.indices.length < smallest.indices.length) {
        smallest = c
      }
    }
    if (!smallest || clusters.size < 2) break

    let best: Cluster | null = null
    let bestDist = Infinity
    for (const c of clusters.values()) {
      if (c.key === smallest.key) continue
      const d = deltaE(smallest.predicted, c.predicted)
      // Prefer larger targets when ΔE is close, so rare colors fold into common ones.
      const score = d - Math.log2(1 + c.indices.length) * 0.15
      if (score < bestDist) {
        bestDist = score
        best = c
      }
    }
    if (!best) break

    for (const i of smallest.indices) {
      out[i].stack = best.stack.slice() as FilamentId[]
      out[i].predicted = { ...best.predicted }
      out[i].error = deltaE(best.predicted, out[i].target)
      best.indices.push(i)
    }
    clusters.delete(smallest.key)
  }

  return out
}

/** Count unique predicted RGB values (same metric as the UI badge). */
export function countUniquePredicted(cells: CellSolveResult[]): number {
  const used = new Set<string>()
  for (const c of cells) used.add(predKey(c.predicted))
  return used.size
}
