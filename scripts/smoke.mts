import { writeFileSync } from 'node:fs'
import { DEFAULT_FILAMENTS } from '../src/lib/color/filaments.ts'
import { DEFAULT_FIRST_LAYER } from '../src/lib/color/firstLayer.ts'
import { deltaE, predictStackColor } from '../src/lib/color/forwardModel.ts'
import { optimizeLayerSwaps } from '../src/lib/color/layerOptimize.ts'
import { solveGrid } from '../src/lib/color/stackSolver.ts'
import { exportThreeMF } from '../src/lib/export/threeMF.ts'
import { buildSheetMeshes } from '../src/lib/geometry/sheet.ts'

async function main() {
  const w = 24
  const h = 16
  const pixels = []
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = x / w
      pixels.push(
        t < 0.25
          ? { r: 0, g: 180, b: 210 }
          : t < 0.5
            ? { r: 210, g: 20, b: 120 }
            : t < 0.75
              ? { r: 235, g: 210, b: 40 }
              : { r: 30, g: 30, b: 30 },
      )
    }
  }

  const opts = {
    mixLayers: 10,
    patternRepeats: 2,
    whiteBackingLayers: 2,
    firstLayer: DEFAULT_FIRST_LAYER,
    filaments: DEFAULT_FILAMENTS,
    beamWidth: 6,
  }

  const t0 = Date.now()
  let cells = solveGrid(pixels, opts)
  cells = optimizeLayerSwaps(cells, DEFAULT_FILAMENTS, 2)
  console.log(
    'solve ms',
    Date.now() - t0,
    'cells',
    cells.length,
    'avg dE',
    (cells.reduce((a, c) => a + c.error, 0) / cells.length).toFixed(2),
  )
  console.log(
    'first layers sample',
    cells.slice(0, 5).map((c) => c.stack[0]),
  )

  const meshes = buildSheetMeshes({
    width: w,
    height: h,
    cellMm: 0.4,
    cells,
    mixLayers: 10,
    whiteBackingLayers: 2,
    totalThicknessMm: 1.5,
    borderWidthMm: 1.2,
    borderRadiusMm: 3,
  })
  console.log(
    'meshes',
    meshes.map((m) => ({
      name: m.name,
      verts: m.vertices.length / 3,
      tris: m.indices.length / 3,
    })),
  )

  const blob = await exportThreeMF(meshes, DEFAULT_FILAMENTS)
  const buf = Buffer.from(await blob.arrayBuffer())
  writeFileSync('/opt/cursor/artifacts/smoke-test.3mf', buf)
  console.log('3mf bytes', buf.length)
  console.log('zip magic', buf.slice(0, 2).toString())

  const pred = predictStackColor(
    [
      'cyan',
      'yellow',
      'cyan',
      'yellow',
      'magenta',
      'yellow',
      'cyan',
      'yellow',
      'magenta',
      'yellow',
    ],
    DEFAULT_FILAMENTS,
    2,
  )
  console.log(
    'sample stack pred',
    pred,
    'dE to greenish',
    deltaE(pred, { r: 40, g: 160, b: 80 }).toFixed(1),
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
