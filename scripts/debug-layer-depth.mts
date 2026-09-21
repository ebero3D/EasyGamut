/**
 * Debug: why do pastels collapse to white at higher mix layer counts?
 * Run: npx tsx scripts/debug-layer-depth.mts
 */
import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'fs'
import { PNG } from 'pngjs'
import {
  DEFAULT_FILAMENTS,
  MIX_FILAMENT_IDS,
  type FilamentId,
  type Rgb,
} from '../src/lib/color/filaments.ts'
import { predictStackColor, rgbToLab } from '../src/lib/color/forwardModel.ts'
import { solveGrid } from '../src/lib/color/stackSolver.ts'
import { DEFAULT_FIRST_LAYER } from '../src/lib/color/firstLayer.ts'

const LOG = '/workspace/.cursor/debug-acb2c3.log'
mkdirSync('/workspace/.cursor', { recursive: true })
writeFileSync(LOG, '')

function log(hypothesisId: string, message: string, data: Record<string, unknown>) {
  appendFileSync(
    LOG,
    JSON.stringify({
      sessionId: 'acb2c3',
      hypothesisId,
      location: 'debug-layer-depth.mts',
      message,
      data,
      timestamp: Date.now(),
    }) + '\n',
  )
}

function stackFrom(counts: Partial<Record<FilamentId, number>>): FilamentId[] {
  const c: Record<FilamentId, number> = {
    cyan: 0,
    magenta: 0,
    yellow: 0,
    black: 0,
    white: 0,
    ...counts,
  }
  const s: FilamentId[] = []
  for (const id of MIX_FILAMENT_IDS) {
    for (let i = 0; i < c[id]; i++) s.push(id)
  }
  return s
}

function isNearWhite(p: Rgb, thresh = 18): boolean {
  const w = DEFAULT_FILAMENTS.white.rgb
  return (
    Math.abs(p.r - w.r) + Math.abs(p.g - w.g) + Math.abs(p.b - w.b) < thresh * 3
  )
}

function chroma(p: Rgb): number {
  const [, a, b] = rgbToLab(p)
  return Math.hypot(a, b)
}

// H1: same pigment:white RATIO looks different at N=5 vs N=12 due to softDensity
console.log('=== H1: ratio-matched magenta pastels ===')
for (const [m, w] of [
  [1, 4],
  [2, 8],
  [3, 12],
  [1, 9],
  [1, 11],
  [2, 10],
  [4, 8],
  [5, 5],
  [6, 6],
] as const) {
  if (m + w > 20) continue
  const p = predictStackColor(
    stackFrom({ magenta: m, white: w }),
    DEFAULT_FILAMENTS,
  )
  const ratio = w / (m + w)
  const line = `${m}M+${w}W ratioW=${ratio.toFixed(2)} -> ${JSON.stringify(p)} chroma=${chroma(p).toFixed(1)} nearW=${isNearWhite(p)}`
  console.log(line)
  log('H1', 'ratio pastel', {
    m,
    w,
    ratio,
    predicted: p,
    chroma: chroma(p),
    nearWhite: isNearWhite(p),
  })
}

// H2: softDensity saturation — absolute pigment dens vs perceived strength
console.log('\n=== H2: softDensity / mono strength vs layer count ===')
for (const n of [1, 2, 3, 5, 8, 10, 12]) {
  const full = predictStackColor(stackFrom({ magenta: n }), DEFAULT_FILAMENTS)
  const withW = predictStackColor(
    stackFrom({ magenta: Math.max(1, Math.round(n / 5)), white: n - Math.max(1, Math.round(n / 5)) }),
    DEFAULT_FILAMENTS,
  )
  log('H2', 'mono and 20% pigment mix', {
    n,
    fullMagenta: full,
    approx20pct: withW,
    chroma20: chroma(withW),
  })
  console.log(`n=${n} fullM`, full, `~20%M`, withW, `chroma`, chroma(withW).toFixed(1))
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

const src = loadPng('/tmp/chromasheet-atlas-source.png')
const nw = 256
const nh = 160
const small: Rgb[] = []
for (let y = 0; y < nh; y++) {
  for (let x = 0; x < nw; x++) {
    small.push(
      src.pixels[
        Math.min(src.h - 1, Math.floor((y * src.h) / nh)) * src.w +
          Math.min(src.w - 1, Math.floor((x * src.w) / nw))
      ],
    )
  }
}

// H3: at higher N, more atlas pixels map to near-white predictions
console.log('\n=== H3: atlas near-white rate & avg chroma by depth ===')
for (const layers of [5, 8, 10, 12]) {
  const solved = solveGrid(small, {
    mixLayers: layers,
    whiteBackingLayers: 2,
    firstLayer: DEFAULT_FIRST_LAYER,
    filaments: DEFAULT_FILAMENTS,
  })
  let near = 0
  let sumCh = 0
  let sumErr = 0
  let allWhiteStacks = 0
  let sumWhiteCount = 0
  for (const c of solved) {
    if (isNearWhite(c.predicted)) near++
    sumCh += chroma(c.predicted)
    sumErr += c.error
    const wc = c.stack.filter((id) => id === 'white').length
    sumWhiteCount += wc
    if (wc === layers) allWhiteStacks++
  }
  const stats = {
    layers,
    nearWhitePct: (100 * near) / solved.length,
    avgChroma: sumCh / solved.length,
    avgErr: sumErr / solved.length,
    allWhitePct: (100 * allWhiteStacks) / solved.length,
    avgWhiteLayers: sumWhiteCount / solved.length,
  }
  console.log(stats)
  log('H3', 'atlas depth stats', stats)

  // write preview
  const out = new PNG({ width: nw, height: nh })
  for (let i = 0; i < solved.length; i++) {
    const o = i * 4
    const p = solved[i].predicted
    out.data[o] = p.r
    out.data[o + 1] = p.g
    out.data[o + 2] = p.b
    out.data[o + 3] = 255
  }
  writeFileSync(`/tmp/atlas-depth-${layers}.png`, PNG.sync.write(out))
}

// H4: light source pixels — what stack wins at 5 vs 12?
console.log('\n=== H4: light target solves 5 vs 12 ===')
const lightTargets: Rgb[] = []
for (let y = Math.floor(nh * 0.75); y < nh; y++) {
  for (let x = 0; x < nw; x += 32) {
    lightTargets.push(small[y * nw + x])
  }
}
for (const layers of [5, 12]) {
  const solved = solveGrid(lightTargets, {
    mixLayers: layers,
    whiteBackingLayers: 2,
    firstLayer: DEFAULT_FIRST_LAYER,
    filaments: DEFAULT_FILAMENTS,
  })
  let near = 0
  const samples = solved.slice(0, 8).map((c) => {
    const counts: Record<string, number> = {}
    for (const id of c.stack) counts[id] = (counts[id] ?? 0) + 1
    if (isNearWhite(c.predicted)) near++
    return { target: c.target, predicted: c.predicted, counts, err: c.error }
  })
  log('H4', 'bottom-band samples', {
    layers,
    nearAmongFirst8: near,
    samples,
  })
  console.log(`layers=${layers}`, samples.slice(0, 4))
}

console.log('\nWrote', LOG)
