/**
 * Debug yellow blockiness + solid magenta on a high-chroma atlas row.
 */
import { readFileSync, writeFileSync, appendFileSync } from 'fs'
import { PNG } from 'pngjs'
import {
  DEFAULT_FILAMENTS,
  MIX_FILAMENT_IDS,
  type FilamentId,
  type Rgb,
} from '../src/lib/color/filaments.ts'
import {
  predictStackColor,
  deltaE,
  rgbToLab,
} from '../src/lib/color/forwardModel.ts'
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
function chroma(p: Rgb) {
  const [, a, b] = rgbToLab(p)
  return Math.hypot(a, b)
}
function countsOf(stack: FilamentId[]) {
  const c: Record<string, number> = {}
  for (const id of stack) c[id] = (c[id] ?? 0) + 1
  return c
}
function isPure(stack: FilamentId[], id: FilamentId) {
  return stack.length > 0 && stack.every((x) => x === id)
}

const src = loadPng('/tmp/chromasheet-atlas-source.png')
const rowCh: { y: number; avg: number }[] = []
for (let y = 0; y < src.h; y += 4) {
  let s = 0
  for (let x = 0; x < src.w; x += 8) s += chroma(src.pixels[y * src.w + x])
  rowCh.push({ y, avg: s / Math.ceil(src.w / 8) })
}
rowCh.sort((a, b) => b.avg - a.avg)
console.log('top chroma rows', rowCh.slice(0, 8))
const yRow = rowCh[0].y
console.log('using y=', yRow)

const layers = 10
const rowTargets: Rgb[] = []
for (let x = 0; x < src.w; x++) rowTargets.push(src.pixels[yRow * src.w + x])
const solved = solveGrid(rowTargets, {
  mixLayers: layers,
  backingLayers: 2,
  firstLayer: DEFAULT_FIRST_LAYER,
  filaments: DEFAULT_FILAMENTS,
})

let runLen = 1
const runs: {
  rgb: Rgb
  len: number
  pure?: string
  startX: number
  counts?: Record<string, number>
}[] = []
for (let x = 1; x <= solved.length; x++) {
  const prev = solved[x - 1].predicted
  const cur = x < solved.length ? solved[x].predicted : null
  const same = cur && cur.r === prev.r && cur.g === prev.g && cur.b === prev.b
  if (same) runLen++
  else {
    const stack = solved[x - 1].stack
    let pure: string | undefined
    for (const id of MIX_FILAMENT_IDS) if (isPure(stack, id)) pure = id
    runs.push({
      rgb: prev,
      len: runLen,
      pure,
      startX: x - runLen,
      counts: countsOf(stack),
    })
    runLen = 1
  }
}
runs.sort((a, b) => b.len - a.len)
const unique = new Set(
  solved.map((c) => `${c.predicted.r},${c.predicted.g},${c.predicted.b}`),
)
console.log(
  'longest runs',
  runs.slice(0, 20).map((r) => ({
    len: r.len,
    pct: +((100 * r.len) / src.w).toFixed(1),
    rgb: r.rgb,
    pure: r.pure,
    counts: r.counts,
    startX: r.startX,
  })),
)
console.log('unique predictions on row', unique.size, 'of', src.w)

console.log('\nscan:')
for (let x = 0; x < src.w; x += 128) {
  const c = solved[x]
  console.log(
    x,
    't',
    c.target,
    'p',
    c.predicted,
    countsOf(c.stack),
    'dE',
    c.error.toFixed(1),
    'pureY',
    isPure(c.stack, 'yellow'),
    'pureM',
    isPure(c.stack, 'magenta'),
  )
}

function zone(name: string, x0: number, x1: number) {
  let pureY = 0
  let pureM = 0
  let n = 0
  const dist = new Map<string, number>()
  for (let x = x0; x < x1; x++) {
    n++
    const c = solved[x]
    if (isPure(c.stack, 'yellow')) pureY++
    if (isPure(c.stack, 'magenta')) pureM++
    const k = JSON.stringify(countsOf(c.stack))
    dist.set(k, (dist.get(k) ?? 0) + 1)
  }
  const top = [...dist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)
  console.log(name, {
    n,
    pureY,
    pureM,
    pureYpct: ((100 * pureY) / n).toFixed(1),
    pureMpct: ((100 * pureM) / n).toFixed(1),
    top,
  })
}
zone('left8%', 0, Math.floor(src.w * 0.08))
zone('yellow15-35%', Math.floor(src.w * 0.15), Math.floor(src.w * 0.35))
zone('green35-50%', Math.floor(src.w * 0.35), Math.floor(src.w * 0.5))
zone('right85-100%', Math.floor(src.w * 0.85), src.w)

for (const x of [
  Math.floor(src.w * 0.22),
  Math.floor(src.w * 0.28),
  Math.floor(src.w * 0.92),
  Math.floor(src.w * 0.04),
]) {
  const t = rowTargets[x]
  const best = solved[x]
  const cands: { label: string; stack: FilamentId[] }[] = [
    { label: 'pureY', stack: Array(layers).fill('yellow') },
    { label: 'pureM', stack: Array(layers).fill('magenta') },
    {
      label: '9Y1C',
      stack: [...Array(9).fill('yellow' as FilamentId), 'cyan'],
    },
    {
      label: '8Y2C',
      stack: [
        ...Array(8).fill('yellow' as FilamentId),
        ...Array(2).fill('cyan' as FilamentId),
      ],
    },
    {
      label: '6Y4C',
      stack: [
        ...Array(6).fill('yellow' as FilamentId),
        ...Array(4).fill('cyan' as FilamentId),
      ],
    },
    {
      label: '9M1W',
      stack: [...Array(9).fill('magenta' as FilamentId), 'white'],
    },
    {
      label: '8M2W',
      stack: [
        ...Array(8).fill('magenta' as FilamentId),
        ...Array(2).fill('white' as FilamentId),
      ],
    },
    {
      label: '8M2C',
      stack: [
        ...Array(8).fill('magenta' as FilamentId),
        ...Array(2).fill('cyan' as FilamentId),
      ],
    },
    {
      label: '7M3Y',
      stack: [
        ...Array(7).fill('magenta' as FilamentId),
        ...Array(3).fill('yellow' as FilamentId),
      ],
    },
    {
      label: '5M5Y',
      stack: [
        ...Array(5).fill('magenta' as FilamentId),
        ...Array(5).fill('yellow' as FilamentId),
      ],
    },
  ]
  const scored = cands.map((c) => ({
    label: c.label,
    dE: deltaE(predictStackColor(c.stack, DEFAULT_FILAMENTS), t),
    p: predictStackColor(c.stack, DEFAULT_FILAMENTS),
  }))
  scored.sort((a, b) => a.dE - b.dE)
  console.log(
    '\nx',
    x,
    'target',
    t,
    'solver',
    countsOf(best.stack),
    'err',
    best.error.toFixed(2),
  )
  console.log('  best alts', scored.slice(0, 4))
}

const strip = new PNG({ width: src.w, height: 48 })
for (let y = 0; y < 48; y++) {
  for (let x = 0; x < src.w; x++) {
    const o = (y * src.w + x) * 4
    const p = y < 24 ? rowTargets[x] : solved[x].predicted
    strip.data[o] = p.r
    strip.data[o + 1] = p.g
    strip.data[o + 2] = p.b
    strip.data[o + 3] = 255
  }
}
writeFileSync('/tmp/gradient-row-compare.png', PNG.sync.write(strip))

appendFileSync(
  '/workspace/.cursor/debug-acb2c3.log',
  JSON.stringify({
    sessionId: 'acb2c3',
    runId: 'gradient-blocks2',
    hypothesisId: 'H1',
    message: 'chroma-row runs',
    data: {
      yRow,
      unique: unique.size,
      topRuns: runs.slice(0, 15).map((r) => ({
        len: r.len,
        pure: r.pure,
        counts: r.counts,
        rgb: r.rgb,
        startX: r.startX,
      })),
    },
    timestamp: Date.now(),
  }) + '\n',
)
console.log('\nWrote /tmp/gradient-row-compare.png')
