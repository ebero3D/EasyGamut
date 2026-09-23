/**
 * Compare undithered vs dithered spectrum row after near-mono CMYK bridge.
 */
import { appendFileSync, writeFileSync, readFileSync } from 'fs'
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
  const c: Record<string, number> = {}
  for (const id of stack) c[id] = (c[id] ?? 0) + 1
  return c
}
function isPure(stack: FilamentId[], id: FilamentId) {
  return stack.length > 0 && stack.every((x) => x === id)
}
function chroma(p: Rgb) {
  const [, a, b] = rgbToLab(p)
  return Math.hypot(a, b)
}
function runStats(
  solved: { predicted: Rgb; stack: FilamentId[]; error: number }[],
  w: number,
) {
  let runLen = 1
  const runs: {
    len: number
    pure?: string
    counts: Record<string, number>
    rgb: Rgb
  }[] = []
  for (let x = 1; x <= solved.length; x++) {
    const prev = solved[x - 1].predicted
    const cur = x < solved.length ? solved[x].predicted : null
    const same = cur && cur.r === prev.r && cur.g === prev.g && cur.b === prev.b
    if (same) runLen++
    else {
      let pure: string | undefined
      for (const id of MIX_FILAMENT_IDS)
        if (isPure(solved[x - 1].stack, id)) pure = id
      runs.push({
        len: runLen,
        pure,
        counts: countsOf(solved[x - 1].stack),
        rgb: prev,
      })
      runLen = 1
    }
  }
  runs.sort((a, b) => b.len - a.len)
  const unique = new Set(
    solved.map((c) => `${c.predicted.r},${c.predicted.g},${c.predicted.b}`),
  )
  // Visual runs (ΔE < 5 ≈ same appearance)
  let vRun = 1
  const vRuns: number[] = []
  for (let x = 1; x <= solved.length; x++) {
    const same =
      x < solved.length &&
      deltaE(solved[x].predicted, solved[x - 1].predicted) < 5
    if (same) vRun++
    else {
      vRuns.push(vRun)
      vRun = 1
    }
  }
  vRuns.sort((a, b) => b - a)
  let pureY = 0
  let pureM = 0
  for (const c of solved) {
    if (isPure(c.stack, 'yellow')) pureY++
    if (isPure(c.stack, 'magenta')) pureM++
  }
  return {
    unique: unique.size,
    maxRun: runs[0]?.len ?? 0,
    maxRunPct: +(((100 * (runs[0]?.len ?? 0)) / w).toFixed(1)),
    maxVisualRun: vRuns[0] ?? 0,
    maxVisualPct: +(((100 * (vRuns[0] ?? 0)) / w).toFixed(1)),
    top5: runs.slice(0, 5).map((r) => ({
      len: r.len,
      pure: r.pure,
      counts: r.counts,
      rgb: r.rgb,
    })),
    pureYpct: +(((100 * pureY) / w).toFixed(1)),
    pureMpct: +(((100 * pureM) / w).toFixed(1)),
    avgErr: +(
      solved.reduce((s, c) => s + c.error, 0) / w
    ).toFixed(2),
  }
}

const src = loadPng('/tmp/chromasheet-atlas-source.png')
let bestY = 0
let bestCh = -1
for (let y = 0; y < Math.min(src.h, 40); y++) {
  let s = 0
  for (let x = 0; x < src.w; x += 4) s += chroma(src.pixels[y * src.w + x])
  if (s > bestCh) {
    bestCh = s
    bestY = y
  }
}
const row: Rgb[] = []
for (let x = 0; x < src.w; x++) row.push(src.pixels[bestY * src.w + x])

const optsBase = {
  mixLayers: 10,
  backingLayers: 2,
  firstLayer: DEFAULT_FIRST_LAYER,
  filaments: DEFAULT_FILAMENTS,
}

const noDither = solveGrid(row, { ...optsBase, ditherStrength: 0 })
const dithered = solveGrid(row, {
  ...optsBase,
  width: row.length,
  ditherStrength: 1,
})

console.log('yRow', bestY)
console.log('noDither', runStats(noDither, src.w))
console.log('dithered', runStats(dithered, src.w))

console.log('\nY/C steps:')
for (let y = 10; y >= 0; y--) {
  const stack = [
    ...Array(y).fill('yellow' as FilamentId),
    ...Array(10 - y).fill('cyan' as FilamentId),
  ]
  const p = predictStackColor(stack, DEFAULT_FILAMENTS)
  const prev =
    y < 10
      ? predictStackColor(
          [
            ...Array(y + 1).fill('yellow' as FilamentId),
            ...Array(9 - y).fill('cyan' as FilamentId),
          ],
          DEFAULT_FILAMENTS,
        )
      : null
  console.log(
    `Y${y}C${10 - y}`,
    p,
    prev ? `dE ${deltaE(prev, p).toFixed(2)}` : 'MONO',
  )
}

const strip = new PNG({ width: src.w, height: 72 })
for (let y = 0; y < 72; y++) {
  for (let x = 0; x < src.w; x++) {
    const o = (y * src.w + x) * 4
    const p =
      y < 24 ? row[x] : y < 48 ? noDither[x].predicted : dithered[x].predicted
    strip.data[o] = p.r
    strip.data[o + 1] = p.g
    strip.data[o + 2] = p.b
    strip.data[o + 3] = 255
  }
}
writeFileSync('/tmp/gradient-dither-compare.png', PNG.sync.write(strip))

// Full atlas top portion with dither
const atlasH = Math.min(src.h, 160)
const atlasPixels: Rgb[] = []
for (let y = 0; y < atlasH; y++) {
  for (let x = 0; x < src.w; x++) atlasPixels.push(src.pixels[y * src.w + x])
}
console.log('solving atlas strip', src.w, 'x', atlasH)
const atlasSolved = solveGrid(atlasPixels, {
  ...optsBase,
  width: src.w,
  ditherStrength: 1,
})
const atlasPng = new PNG({ width: src.w, height: atlasH * 2 })
for (let y = 0; y < atlasH; y++) {
  for (let x = 0; x < src.w; x++) {
    const i = y * src.w + x
    const o1 = (y * src.w + x) * 4
    const o2 = ((y + atlasH) * src.w + x) * 4
    const t = atlasPixels[i]
    const p = atlasSolved[i].predicted
    atlasPng.data[o1] = t.r
    atlasPng.data[o1 + 1] = t.g
    atlasPng.data[o1 + 2] = t.b
    atlasPng.data[o1 + 3] = 255
    atlasPng.data[o2] = p.r
    atlasPng.data[o2 + 1] = p.g
    atlasPng.data[o2 + 2] = p.b
    atlasPng.data[o2 + 3] = 255
  }
}
writeFileSync('/tmp/atlas-dither-10.png', PNG.sync.write(atlasPng))
// Also copy expected-only for UI comparison
const expOnly = new PNG({ width: src.w, height: atlasH })
for (let y = 0; y < atlasH; y++) {
  for (let x = 0; x < src.w; x++) {
    const i = y * src.w + x
    const o = (y * src.w + x) * 4
    const p = atlasSolved[i].predicted
    expOnly.data[o] = p.r
    expOnly.data[o + 1] = p.g
    expOnly.data[o + 2] = p.b
    expOnly.data[o + 3] = 255
  }
}
writeFileSync('/tmp/atlas-expected-dither-10.png', PNG.sync.write(expOnly))

appendFileSync(
  '/workspace/.cursor/debug-acb2c3.log',
  JSON.stringify({
    sessionId: 'acb2c3',
    runId: 'cmyk-bridge-dither',
    hypothesisId: 'H1-H2',
    message: 'CMYK near-mono bridge + dither verify',
    data: {
      noDither: runStats(noDither, src.w),
      dithered: runStats(dithered, src.w),
    },
    timestamp: Date.now(),
  }) + '\n',
)
console.log('wrote compare + atlas PNGs')
