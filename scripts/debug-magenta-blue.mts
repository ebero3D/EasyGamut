/**
 * Analyze magenta edges and blue→cyan transition on current solver.
 */
import { readFileSync, writeFileSync, appendFileSync } from 'fs'
import { PNG } from 'pngjs'
import {
  DEFAULT_FILAMENTS,
  MIX_FILAMENT_IDS,
  type FilamentId,
  type Rgb,
} from '../src/lib/color/filaments.ts'
import { deltaE, predictStackColor, rgbToLab } from '../src/lib/color/forwardModel.ts'
import { solveGrid } from '../src/lib/color/stackSolver.ts'
import { DEFAULT_FIRST_LAYER } from '../src/lib/color/firstLayer.ts'

function loadPng(path: string) {
  const png = PNG.sync.read(readFileSync(path))
  const pixels: Rgb[] = []
  for (let i = 0; i < png.width * png.height; i++) {
    const o = i * 4
    const a = png.data[o + 3] / 255
    pixels.push({
      r: Math.round(png.data[o] * a + 255 * (1 - a)),
      g: Math.round(png.data[o + 1] * a + 255 * (1 - a)),
      b: Math.round(png.data[o + 2] * a + 255 * (1 - a)),
    })
  }
  return { w: png.width, h: png.height, pixels }
}
function countsOf(stack: FilamentId[]) {
  const c: Record<string, number> = {
    cyan: 0,
    magenta: 0,
    yellow: 0,
    black: 0,
    white: 0,
  }
  for (const id of stack) c[id]++
  return c
}

const src = loadPng('/tmp/chromasheet-atlas-source.png')
const yRow = 8
const row: Rgb[] = []
for (let x = 0; x < src.w; x++) row.push(src.pixels[yRow * src.w + x])

const opts = {
  mixLayers: 10,
  backingLayers: 2,
  firstLayer: DEFAULT_FIRST_LAYER,
  filaments: DEFAULT_FILAMENTS,
}
const noDith = solveGrid(row, { ...opts, ditherStrength: 0 })
const dithered = solveGrid(row, { ...opts, width: row.length, ditherStrength: 1 })

function scanZone(
  name: string,
  x0: number,
  x1: number,
  cells: typeof noDith,
) {
  console.log('\n===', name, `[${x0},${x1})`, '===')
  const step = Math.max(1, Math.floor((x1 - x0) / 16))
  for (let x = x0; x < x1; x += step) {
    const c = cells[x]
    console.log(
      x,
      't',
      row[x],
      'p',
      c.predicted,
      countsOf(c.stack),
      'dE',
      c.error.toFixed(1),
    )
  }
  let maxJ = 0
  let maxX = x0
  for (let x = x0 + 1; x < x1; x++) {
    const d = deltaE(cells[x].predicted, cells[x - 1].predicted)
    if (d > maxJ) {
      maxJ = d
      maxX = x
    }
  }
  console.log(
    'max jump',
    maxJ.toFixed(1),
    'at x',
    maxX,
    'from',
    countsOf(cells[maxX - 1].stack),
    cells[maxX - 1].predicted,
    'to',
    countsOf(cells[maxX].stack),
    cells[maxX].predicted,
  )
  console.log('targets at jump:', row[maxX - 1], '→', row[maxX])
}

scanZone('left magenta/red 0-12%', 0, Math.floor(src.w * 0.12), noDith)
scanZone(
  'cyan-blue 45-60%',
  Math.floor(src.w * 0.45),
  Math.floor(src.w * 0.6),
  noDith,
)
scanZone(
  'blue-violet 60-75%',
  Math.floor(src.w * 0.6),
  Math.floor(src.w * 0.75),
  noDith,
)
scanZone(
  'violet-magenta 75-92%',
  Math.floor(src.w * 0.75),
  Math.floor(src.w * 0.92),
  noDith,
)
scanZone('right magenta 92-100%', Math.floor(src.w * 0.92), src.w, noDith)

console.log('\n=== M/C axis ===')
for (let m = 10; m >= 0; m--) {
  const stack = [
    ...Array(m).fill('magenta' as FilamentId),
    ...Array(10 - m).fill('cyan' as FilamentId),
  ]
  const p = predictStackColor(stack, DEFAULT_FILAMENTS)
  const prev =
    m < 10
      ? predictStackColor(
          [
            ...Array(m + 1).fill('magenta' as FilamentId),
            ...Array(9 - m).fill('cyan' as FilamentId),
          ],
          DEFAULT_FILAMENTS,
        )
      : null
  console.log(
    `M${m}C${10 - m}`,
    p,
    prev ? `dE ${deltaE(prev, p).toFixed(2)}` : '',
  )
}

console.log('\n=== C→green (C+Y) near cyan, and C+white ===')
const combos: [string, Partial<Record<FilamentId, number>>][] = [
  ['C10', { cyan: 10 }],
  ['C9W1', { cyan: 9, white: 1 }],
  ['C8W2', { cyan: 8, white: 2 }],
  ['C9Y1', { cyan: 9, yellow: 1 }],
  ['C8Y2', { cyan: 8, yellow: 2 }],
  ['C7Y3', { cyan: 7, yellow: 3 }],
  ['C6Y4', { cyan: 6, yellow: 4 }],
  ['C5Y5', { cyan: 5, yellow: 5 }],
  ['C9M1', { cyan: 9, magenta: 1 }],
  ['C8M2', { cyan: 8, magenta: 2 }],
  ['C7M3', { cyan: 7, magenta: 3 }],
  ['C5M5', { cyan: 5, magenta: 5 }],
  ['C4M6', { cyan: 4, magenta: 6 }],
  ['C3M7', { cyan: 3, magenta: 7 }],
  ['C2M8', { cyan: 2, magenta: 8 }],
  ['C1M9', { cyan: 1, magenta: 9 }],
  ['M10', { magenta: 10 }],
  ['M9Y1', { magenta: 9, yellow: 1 }],
  ['M8Y2', { magenta: 8, yellow: 2 }],
  ['M9W1', { magenta: 9, white: 1 }],
]
for (const [label, counts] of combos) {
  const stack: FilamentId[] = []
  for (const id of MIX_FILAMENT_IDS) {
    for (let i = 0; i < (counts[id] ?? 0); i++) stack.push(id)
  }
  console.log(label, predictStackColor(stack, DEFAULT_FILAMENTS))
}

// At the biggest jumps, list nearby palette alternatives by Lab distance to target
function altsAt(x: number) {
  const t = row[x]
  const tl = rgbToLab(t)
  const layers = 10
  type Entry = { counts: Record<string, number>; predicted: Rgb; d: number }
  const entries: Entry[] = []
  function rec(
    i: number,
    rem: number,
    cur: Record<FilamentId, number>,
  ) {
    const ids = MIX_FILAMENT_IDS
    if (i === ids.length - 1) {
      cur[ids[i]] = rem
      const stack: FilamentId[] = []
      for (const id of ids)
        for (let n = 0; n < cur[id]; n++) stack.push(id)
      const predicted = predictStackColor(stack, DEFAULT_FILAMENTS)
      const lab = rgbToLab(predicted)
      const d = Math.hypot(lab[0] - tl[0], lab[1] - tl[1], lab[2] - tl[2])
      entries.push({ counts: { ...cur }, predicted, d })
      return
    }
    for (let n = 0; n <= rem; n++) {
      cur[ids[i]] = n
      rec(i + 1, rem - n, cur)
    }
  }
  rec(0, layers, {
    cyan: 0,
    magenta: 0,
    yellow: 0,
    black: 0,
    white: 0,
  })
  entries.sort((a, b) => a.d - b.d)
  console.log(
    '\nalts at x',
    x,
    'target',
    t,
    'winner',
    countsOf(noDith[x].stack),
    noDith[x].predicted,
  )
  console.log(
    'top8',
    entries.slice(0, 8).map((e) => ({
      d: +e.d.toFixed(1),
      counts: e.counts,
      p: e.predicted,
    })),
  )
}

// Find max jump positions from scans
function findMaxJump(x0: number, x1: number) {
  let maxJ = 0
  let maxX = x0
  for (let x = x0 + 1; x < x1; x++) {
    const d = deltaE(noDith[x].predicted, noDith[x - 1].predicted)
    if (d > maxJ) {
      maxJ = d
      maxX = x
    }
  }
  return maxX
}
altsAt(findMaxJump(0, Math.floor(src.w * 0.12)))
altsAt(findMaxJump(Math.floor(src.w * 0.45), Math.floor(src.w * 0.6)))
altsAt(findMaxJump(Math.floor(src.w * 0.85), src.w))

// Compare dithered vs noDith jump sizes in magenta/blue
function maxJump(cells: typeof noDith, x0: number, x1: number) {
  let maxJ = 0
  for (let x = x0 + 1; x < x1; x++) {
    maxJ = Math.max(maxJ, deltaE(cells[x].predicted, cells[x - 1].predicted))
  }
  return maxJ
}
const zones = [
  ['left', 0, Math.floor(src.w * 0.12)],
  ['cyanBlue', Math.floor(src.w * 0.45), Math.floor(src.w * 0.6)],
  ['rightMag', Math.floor(src.w * 0.85), src.w],
] as const
const jumpData: Record<string, unknown> = {}
for (const [name, a, b] of zones) {
  jumpData[name] = {
    noDith: +maxJump(noDith, a, b).toFixed(1),
    dither: +maxJump(dithered, a, b).toFixed(1),
  }
}
console.log('\njump sizes', jumpData)

appendFileSync(
  '/workspace/.cursor/debug-acb2c3.log',
  JSON.stringify({
    sessionId: 'acb2c3',
    runId: 'magenta-blue-scan',
    hypothesisId: 'H-MB',
    message: 'magenta/blue zone analysis',
    data: jumpData,
    timestamp: Date.now(),
  }) + '\n',
)
