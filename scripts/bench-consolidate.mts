/**
 * Bench: mesh box count before/after min-feature consolidate on a dithered gradient.
 */
import { DEFAULT_FILAMENTS } from '../src/lib/color/filaments'
import { solveGrid } from '../src/lib/color/stackSolver'
import { optimizeLayerSwaps } from '../src/lib/color/layerOptimize'
import { consolidateCellStacks } from '../src/lib/geometry/consolidate'
import { buildSheetMeshes } from '../src/lib/geometry/sheet'
import { MIN_PRINTABLE_FEATURE_MM } from '../src/lib/image/loadImage'
import type { Rgb } from '../src/lib/color/filaments'

function countBoxes(
  width: number,
  height: number,
  cellMm: number,
  cells: ReturnType<typeof solveGrid>,
  mixLayers: number,
) {
  const meshes = buildSheetMeshes({
    width,
    height,
    cellMm,
    cells,
    mixLayers,
    backingLayers: 2,
  backingColor: 'black',
    totalThicknessMm: (mixLayers + 2) * 0.12,
    borderWidthMm: 1.2,
    borderRadiusMm: 3,
  })
  let boxes = 0
  let tris = 0
  for (const m of meshes) {
    boxes += m.indices.length / 36 // 12 tris × 3 idx per box face set ≈ 36 idx/box
    tris += m.indices.length / 3
  }
  return { boxes: Math.round(boxes), tris, meshParts: meshes.length }
}

function makeGradient(w: number, h: number): Rgb[] {
  const pixels: Rgb[] = new Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = x / Math.max(1, w - 1)
      // Yellow → magenta-ish ramp that dither loves to speckledize
      pixels[y * w + x] = {
        r: Math.round(255 * (1 - t * 0.2)),
        g: Math.round(255 * (1 - t)),
        b: Math.round(80 + 175 * t),
      }
    }
  }
  return pixels
}

const mixLayers = 10
const widthMm = 60
const cellMm = MIN_PRINTABLE_FEATURE_MM
const width = Math.floor(widthMm / cellMm)
const height = Math.floor(40 / cellMm)
const pixels = makeGradient(width, height)

console.log(
  `grid ${width}×${height} @ ${cellMm} mm  (min feature ${MIN_PRINTABLE_FEATURE_MM} mm)`,
)

const solved = solveGrid(pixels, {
  mixLayers,
  backingLayers: 2,
  backingColor: 'black',
  firstLayer: { mode: 'auto' },
  filaments: DEFAULT_FILAMENTS,
  width,
})
const optimized = optimizeLayerSwaps(solved, DEFAULT_FILAMENTS, 2)
const before = countBoxes(width, height, cellMm, optimized, mixLayers)

const consolidated = consolidateCellStacks(
  optimized,
  width,
  height,
  cellMm,
  DEFAULT_FILAMENTS,
)
const after = countBoxes(width, height, cellMm, consolidated, mixLayers)

let stackEdits = 0
for (let i = 0; i < optimized.length; i++) {
  const a = optimized[i].stack
  const b = consolidated[i].stack
  for (let z = 0; z < a.length; z++) if (a[z] !== b[z]) stackEdits++
}

let meanDe = 0
for (let i = 0; i < optimized.length; i++) {
  meanDe += consolidated[i].error
}
meanDe /= consolidated.length

console.log('before', before)
console.log('after ', after)
console.log(
  `box reduction ${(100 * (1 - after.boxes / Math.max(1, before.boxes))).toFixed(1)}%  stack layer-edits ${stackEdits}  mean ΔE ${meanDe.toFixed(2)}`,
)
