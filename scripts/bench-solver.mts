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
    const t = (i * 7919) % 256
    out[i] = {
      r: (t * 3) % 256,
      g: (t * 5 + 40) % 256,
      b: (t * 7 + 90) % 256,
    }
  }
  return out
}

function run(label: string, n: number, mixLayers: number) {
  const pixels = makePixels(n)
  const opts = {
    mixLayers,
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

run('small 96² ×10', 96 * 96, 10)
run('medium 200² ×10', 200 * 200, 10)
run('deep 96² ×20', 96 * 96, 20)
run('deeper 64² ×30', 64 * 64, 30)
