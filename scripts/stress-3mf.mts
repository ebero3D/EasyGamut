/**
 * Stress-test 3MF export on a large noisy grid (the previous failure mode).
 * Run: npx tsx scripts/stress-3mf.mts
 */
import { DEFAULT_FILAMENTS } from '../src/lib/color/filaments'
import { DEFAULT_FIRST_LAYER } from '../src/lib/color/firstLayer'
import { solveGrid } from '../src/lib/color/stackSolver'
import { buildSheetMeshes } from '../src/lib/geometry/sheet'
import { exportThreeMF } from '../src/lib/export/threeMF'
import type { Rgb } from '../src/lib/color/filaments'

function pixels(n: number): Rgb[] {
  const out: Rgb[] = new Array(n)
  for (let i = 0; i < n; i++) {
    out[i] = {
      r: (i * 37) % 256,
      g: (i * 91) % 256,
      b: (i * 17) % 256,
    }
  }
  return out
}

const W = 450
const H = 400
const N = W * H
console.log(`Solving ${W}x${H} = ${N} cells…`)
const t0 = performance.now()
const cells = solveGrid(pixels(N), {
  mixLayers: 10,
  backingLayers: 2,
  backingColor: 'black',
  firstLayer: DEFAULT_FIRST_LAYER,
  filaments: DEFAULT_FILAMENTS,
})
console.log(`solve ${(performance.now() - t0).toFixed(0)}ms`)

const t1 = performance.now()
const meshes = buildSheetMeshes({
  width: W,
  height: H,
  cellMm: 80 / W,
  cells,
  mixLayers: 10,
  backingLayers: 2,
  backingColor: 'black',
  totalThicknessMm: 1.44,
  borderWidthMm: 1.2,
  borderRadiusMm: 3,
})
const verts = meshes.reduce((s, m) => s + m.vertices.length / 3, 0)
const tris = meshes.reduce((s, m) => s + m.indices.length / 3, 0)
console.log(
  `mesh ${(performance.now() - t1).toFixed(0)}ms — ${meshes.length} objects, ${verts} verts, ${tris} tris`,
)

const t2 = performance.now()
const blob = await exportThreeMF(meshes, DEFAULT_FILAMENTS)
console.log(
  `export ${(performance.now() - t2).toFixed(0)}ms — ${(blob.size / 1024 / 1024).toFixed(2)} MB`,
)
if (blob.size < 1000) throw new Error('export too small')
console.log('PASS')
