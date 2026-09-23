import {
  buildSheetFrameLayout,
  buildSheetMeshes,
  pointInRoundedRect,
} from '../src/lib/geometry/sheet.ts'
import { DEFAULT_SETTINGS } from '../src/lib/settings.ts'

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

const cellMm = 1
const w = 20
const h = 16
const borderWidthMm = 3
const borderRadiusMm = 2

const frame = buildSheetFrameLayout(
  w,
  h,
  cellMm,
  borderWidthMm,
  borderRadiusMm,
)
assert(frame.pad === 3, `pad ${frame.pad}`)
assert(frame.outerWidth === w + 6, `ow ${frame.outerWidth}`)
assert(frame.outerHeight === h + 6, `oh ${frame.outerHeight}`)

let border = 0
let content = 0
let empty = 0
for (const role of frame.roles) {
  if (role === 'border') border++
  else if (role === 'content') content++
  else empty++
}
assert(content === w * h, `content ${content}`)
assert(border > 0, 'expected border cells')
assert(empty > 0, 'expected cut corner empties with radius')

// Outer corner cell center should be empty when radius cuts it
const cornerRole = frame.roles[0]
assert(cornerRole === 'empty', `corner role ${cornerRole}`)

// Mid-edge outer cell should be border
const midTop = frame.roles[Math.floor(frame.outerWidth / 2)]
assert(midTop === 'border', `midTop ${midTop}`)

assert(pointInRoundedRect(10, 10, 100, 80, 2), 'center in rect')
assert(!pointInRoundedRect(0.2, 0.2, 100, 80, 8), 'sharp corner out')

const cells = Array.from({ length: w * h }, () => ({
  stack: Array.from({ length: 10 }, () => 'cyan' as const),
  target: { r: 0, g: 180, b: 210 },
  predicted: { r: 0, g: 180, b: 210 },
  error: 0,
}))

const meshes = buildSheetMeshes({
  width: w,
  height: h,
  cellMm,
  cells,
  mixLayers: DEFAULT_SETTINGS.mixLayers,
  backingLayers: DEFAULT_SETTINGS.backingLayers,
  backingColor: 'black',
  totalThicknessMm:
    (DEFAULT_SETTINGS.mixLayers + DEFAULT_SETTINGS.backingLayers) *
    DEFAULT_SETTINGS.layerHeightMm,
  borderWidthMm,
  borderRadiusMm,
})
const black = meshes.find((m) => m.filament === 'black')
assert(black && black.vertices.length > 0, 'black frame mesh missing')
const cyan = meshes.find((m) => m.filament === 'cyan')
assert(cyan && cyan.vertices.length > 0, 'content mesh missing')

console.log('border-frame smoke ok', {
  border,
  content,
  empty,
  meshes: meshes.map((m) => m.name),
})
