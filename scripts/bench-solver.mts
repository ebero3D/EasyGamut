/**
 * Quick local benchmark for the palette stack solver.
 * Run: npx tsx scripts/bench-solver.mts
 */
import { DEFAULT_FILAMENTS } from '../src/lib/color/filaments'
import { DEFAULT_FIRST_LAYER } from '../src/lib/color/firstLayer'
import { solveGrid } from '../src/lib/color/stackSolver'
import { optimizeLayerSwaps } from '../src/lib/color/layerOptimize'
import type { Rgb } from '../src/lib/color/filaments'

function makePixels(n: number): Rgb[] {
  const out: Rgb[] = new Array(n)
  for (let i = 0; i < n; i++) {
    // Pseudo-photo variance + some repeats
    const t = (i * 7919) % 256
    out[i] = {
      r: (t * 3) % 256,
      g: (t * 5 + 40) % 256,
      b: (t * 7 + 90) % 256,
    }
  }
  return out
}

function run(label: string, n: number, mixLayers: number, patternRepeats: number) {
  const pixels = makePixels(n)
  const opts = {
    mixLayers,
    patternRepeats,
    whiteBackingLayers: 2,
    firstLayer: DEFAULT_FIRST_LAYER,
    filaments: DEFAULT_FILAMENTS,
  }
  const t0 = performance.now()
  const cells = solveGrid(pixels, opts)
  const t1 = performance.now()
  const optimized = optimizeLayerSwaps(cells, DEFAULT_FILAMENTS, 2)
  const t2 = performance.now()
  const avgErr =
    optimized.reduce((s, c) => s + c.error, 0) / Math.max(1, optimized.length)
  console.log(
    `${label}: n=${n} layers=${mixLayers} → solve ${(t1 - t0).toFixed(0)}ms, optimize ${(t2 - t1).toFixed(0)}ms, avgΔE ${avgErr.toFixed(2)}`,
  )
}

run('small 96²', 96 * 96, 10, 2)
run('medium 200²', 200 * 200, 10, 2)
run('large 300²', 300 * 300, 10, 2)
run('deep 96² ×15', 96 * 96, 15, 3)
