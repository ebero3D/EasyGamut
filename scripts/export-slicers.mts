/**
 * Write one small 3MF per slicer target for manual / CLI checks.
 * Run: npx tsx scripts/export-slicers.mts [outDir]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_FILAMENTS, type Rgb } from '../src/lib/color/filaments'
import { DEFAULT_FIRST_LAYER } from '../src/lib/color/firstLayer'
import { solveGrid } from '../src/lib/color/stackSolver'
import { buildSheetMeshes } from '../src/lib/geometry/sheet'
import { exportThreeMF } from '../src/lib/export/threeMF'
import { BAMBU_PRINTERS, SLICER_OPTIONS } from '../src/lib/export/slicers'

const outDir = process.argv[2] ?? 'slicer-test'
mkdirSync(outDir, { recursive: true })

const W = 40
const H = 30
const pixels: Rgb[] = []
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    pixels.push({ r: (x * 255) / W, g: (y * 255) / H, b: 128 })
  }
}
const mixLayers = 6
const backingLayers = 1
const layerHeightMm = 0.12
const cells = solveGrid(pixels, {
  mixLayers,
  backingLayers,
  backingColor: 'black',
  firstLayer: DEFAULT_FIRST_LAYER,
  filaments: DEFAULT_FILAMENTS,
})
const meshes = buildSheetMeshes({
  width: W,
  height: H,
  cellMm: 1,
  cells,
  mixLayers,
  backingLayers,
  backingColor: 'black',
  totalThicknessMm: (mixLayers + backingLayers) * layerHeightMm,
  borderWidthMm: 2,
  borderRadiusMm: 2,
})
console.log('objects:', meshes.map((m) => m.name).join(', '))

const targets = [
  ...SLICER_OPTIONS.filter((s) => s.id !== 'bambu').map((s) => ({
    file: s.id,
    options: { slicer: s.id, layerHeightMm },
  })),
  ...BAMBU_PRINTERS.map((p) => ({
    file: `bambu-${p.id}`,
    options: { slicer: 'bambu' as const, layerHeightMm, bambuPrinter: p.id },
  })),
]
for (const t of targets) {
  const blob = await exportThreeMF(meshes, DEFAULT_FILAMENTS, t.options)
  const file = join(outDir, `test-${t.file}.3mf`)
  writeFileSync(file, Buffer.from(await blob.arrayBuffer()))
  console.log(file, blob.size)
}
