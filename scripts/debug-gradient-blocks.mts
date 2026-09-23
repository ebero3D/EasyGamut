/**
 * Debug yellow blockiness + solid magenta edges on atlas gradients.
 * Run: npx tsx scripts/debug-gradient-blocks.mts
 */
import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'fs'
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

const LOG = '/workspace/.cursor/debug-acb2c3.log'
mkdirSync('/workspace/.cursor', { recursive: true })

function log(
  hypothesisId: string,
  message: string,
  data: Record<string, unknown>,
) {
  appendFileSync(
    LOG,
    JSON.stringify({
      sessionId: 'acb2c3',
      runId: 'gradient-blocks',
      hypothesisId,
      location: 'debug-gradient-blocks.mts',
      message,
      data,
      timestamp: Date.now(),
    }) + '\n',
  )
}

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

function countsOf(stack: FilamentId[]): Record<string, number> {
  const c: Record<string, number> = {}
  for (const id of stack) c[id] = (c[id] ?? 0) + 1
  return c
}

function isPure(stack: FilamentId[], id: FilamentId): boolean {
  return stack.length > 0 && stack.every((x) => x === id)
}

const src = loadPng('/tmp/chromasheet-atlas-source.png')
const layers = 10
const yRow = Math.floor(src.h * 0.12) // top rainbow band
const rowTargets: Rgb[] = []
for (let x = 0; x < src.w; x++) rowTargets.push(src.pixels[yRow * src.w + x])

const solved = solveGrid(rowTargets, {
  mixLayers: layers,
  backingLayers: 2,
  firstLayer: DEFAULT_FIRST_LAYER,
  filaments: DEFAULT_FILAMENTS,
})

// H1: large runs of identical predicted RGB (blockiness)
let runLen = 1
const runs: { rgb: Rgb; len: number; pure?: string; startX: number }[] = []
for (let x = 1; x <= solved.length; x++) {
  const prev = solved[x - 1].predicted
  const cur = x < solved.length ? solved[x].predicted : null
  const same =
    cur &&
    cur.r === prev.r &&
    cur.g === prev.g &&
    cur.b === prev.b
  if (same) runLen++
  else {
    const stack = solved[x - 1].stack
    let pure: string | undefined
    for (const id of MIX_FILAMENT_IDS) {
      if (isPure(stack, id)) pure = id
    }
    runs.push({ rgb: prev, len: runLen, pure, startX: x - runLen })
    runLen = 1
  }
}
runs.sort((a, b) => b.len - a.len)
console.log('=== H1: longest identical prediction runs on top row ===')
console.log(
  runs.slice(0, 15).map((r) => ({
    len: r.len,
    pct: ((100 * r.len) / src.w).toFixed(1),
    rgb: r.rgb,
    pure: r.pure,
    startX: r.startX,
  })),
)
log('H1', 'longest prediction runs', {
  layers,
  topRuns: runs.slice(0, 12),
  totalUniquePredictions: new Set(
    solved.map((c) => `${c.predicted.r},${c.predicted.g},${c.predicted.b}`),
  ).size,
})

// H2: magenta edge — rightmost 15% how often pure magenta?
const x0 = Math.floor(src.w * 0.85)
let pureM = 0
let mixedM = 0
const magSamples: unknown[] = []
for (let x = x0; x < src.w; x += Math.max(1, Math.floor((src.w - x0) / 20))) {
  const c = solved[x]
  const pure = isPure(c.stack, 'magenta')
  if (pure) pureM++
  else if (c.stack.includes('magenta')) mixedM++
  magSamples.push({
    x,
    target: c.target,
    predicted: c.predicted,
    counts: countsOf(c.stack),
    pure,
    err: c.error,
  })
}
console.log('\n=== H2: right-edge magenta ===', { pureM, mixedM, samples: magSamples.length })
log('H2', 'right-edge magenta purity', { pureM, mixedM, magSamples })

// left edge too
const x1 = Math.floor(src.w * 0.08)
let pureML = 0
for (let x = 0; x < x1; x += 8) {
  if (isPure(solved[x].stack, 'magenta')) pureML++
}
log('H2b', 'left-edge pure magenta samples', {
  pureML,
  checked: Math.ceil(x1 / 8),
})

// H3: yellow region — middle-left, run purity
const yx0 = Math.floor(src.w * 0.15)
const yx1 = Math.floor(src.w * 0.35)
let pureY = 0
let totalY = 0
const yellowRuns = new Map<string, number>()
for (let x = yx0; x < yx1; x++) {
  totalY++
  const c = solved[x]
  if (isPure(c.stack, 'yellow')) pureY++
  const key = JSON.stringify(countsOf(c.stack))
  yellowRuns.set(key, (yellowRuns.get(key) ?? 0) + 1)
}
const topYellow = [...yellowRuns.entries()]
  .sort((a, b) => b[1] - a[1])
  .slice(0, 8)
console.log('\n=== H3: yellow band stack distribution ===', {
  pureY,
  totalY,
  purePct: ((100 * pureY) / totalY).toFixed(1),
  topYellow,
})
log('H3', 'yellow band stacks', { pureY, totalY, topYellow })

// H4: for a yellow→green gradient sample, compare ΔE of pure Y vs Y+C mixes
console.log('\n=== H4: palette alternatives along yellow-green ===')
const alts: unknown[] = []
for (const x of [
  Math.floor(src.w * 0.2),
  Math.floor(src.w * 0.25),
  Math.floor(src.w * 0.3),
  Math.floor(src.w * 0.9),
  Math.floor(src.w * 0.95),
]) {
  const t = rowTargets[x]
  const best = solved[x]
  // score pure yellow / pure magenta / 50-50 mixes manually
  const candidates: { label: string; stack: FilamentId[] }[] = [
    {
      label: 'pureY',
      stack: Array(layers).fill('yellow'),
    },
    {
      label: 'pureM',
      stack: Array(layers).fill('magenta'),
    },
    {
      label: '9Y1C',
      stack: [
        ...Array(9).fill('yellow' as FilamentId),
        ...Array(1).fill('cyan' as FilamentId),
      ],
    },
    {
      label: '8Y2C',
      stack: [
        ...Array(8).fill('yellow' as FilamentId),
        ...Array(2).fill('cyan' as FilamentId),
      ],
    },
    {
      label: '7Y3C',
      stack: [
        ...Array(7).fill('yellow' as FilamentId),
        ...Array(3).fill('cyan' as FilamentId),
      ],
    },
    {
      label: '9M1W',
      stack: [
        ...Array(9).fill('magenta' as FilamentId),
        ...Array(1).fill('white' as FilamentId),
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
  ]
  const scored = candidates.map((c) => {
    const p = predictStackColor(c.stack, DEFAULT_FILAMENTS)
    return { label: c.label, predicted: p, dE: deltaE(p, t) }
  })
  scored.sort((a, b) => a.dE - b.dE)
  alts.push({
    x,
    target: t,
    solver: {
      predicted: best.predicted,
      counts: countsOf(best.stack),
      err: best.error,
    },
    top3: scored.slice(0, 3),
  })
}
console.log(JSON.stringify(alts, null, 2))
log('H4', 'manual mix alternatives vs solver', { alts })

// Write predicted row as 1px-tall strip scaled for viewing
const strip = new PNG({ width: src.w, height: 40 })
for (let y = 0; y < 40; y++) {
  for (let x = 0; x < src.w; x++) {
    const o = (y * src.w + x) * 4
    const p = y < 20 ? rowTargets[x] : solved[x].predicted
    strip.data[o] = p.r
    strip.data[o + 1] = p.g
    strip.data[o + 2] = p.b
    strip.data[o + 3] = 255
  }
}
writeFileSync('/tmp/gradient-row-compare.png', PNG.sync.write(strip))
console.log('\nWrote /tmp/gradient-row-compare.png (top=source, bottom=solved)')
