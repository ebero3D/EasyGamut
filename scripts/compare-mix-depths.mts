/**
 * Compare average ΔE across mix stack depths on a fixed swatch set.
 * Helps pick a practical mix-layer budget. Run: npx tsx scripts/compare-mix-depths.mts
 */
import { DEFAULT_FILAMENTS } from '../src/lib/color/filaments'
import { DEFAULT_FIRST_LAYER } from '../src/lib/color/firstLayer'
import { solveGrid } from '../src/lib/color/stackSolver'
import type { Rgb } from '../src/lib/color/filaments'

const swatches: Rgb[] = []
for (let r = 0; r < 6; r++) {
  for (let g = 0; g < 6; g++) {
    for (let b = 0; b < 6; b++) {
      swatches.push({
        r: Math.round((r / 5) * 255),
        g: Math.round((g / 5) * 255),
        b: Math.round((b / 5) * 255),
      })
    }
  }
}

console.log(`Swatches: ${swatches.length}`)
for (const mixLayers of [3, 5, 8, 10, 12, 15, 20, 25, 30]) {
  const t0 = performance.now()
  const cells = solveGrid(swatches, {
    mixLayers,
    blackBackingLayers: 2,
    firstLayer: DEFAULT_FIRST_LAYER,
    filaments: DEFAULT_FILAMENTS,
  })
  const ms = performance.now() - t0
  const avg = cells.reduce((s, c) => s + c.error, 0) / cells.length
  const p90 = [...cells.map((c) => c.error)].sort((a, b) => a - b)[
    Math.floor(cells.length * 0.9)
  ]
  console.log(
    `mix=${String(mixLayers).padStart(2)}  avgΔE ${avg.toFixed(2)}  p90 ${p90.toFixed(2)}  ${ms.toFixed(0)}ms`,
  )
}
