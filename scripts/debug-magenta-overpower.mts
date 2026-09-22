/**
 * Hypothesis tests: why 12-layer skin goes magenta vs 5-layer.
 * H1: consolidate absorbs Y/W islands into M on a layer → predicted turns magenta
 * H2: dither second-best picks high-M entries for skin
 * H3: high-layer palette NN prefers high absolute M counts for warm skin
 * H4: white shirts pick CMY at high layers (speckle source)
 */
import { readFileSync, appendFileSync, mkdirSync } from 'fs'
import { inflateSync } from 'zlib'
import {
  DEFAULT_FILAMENTS,
  type FilamentId,
  type Rgb,
} from '../src/lib/color/filaments.ts'
import { DEFAULT_FIRST_LAYER } from '../src/lib/color/firstLayer.ts'
import { solveGrid } from '../src/lib/color/stackSolver.ts'
import { optimizeLayerSwaps } from '../src/lib/color/layerOptimize.ts'
import { consolidateCellStacks } from '../src/lib/geometry/consolidate.ts'
import { rgbToLab, deltaE } from '../src/lib/color/forwardModel.ts'

const LOG = '/workspace/.cursor/debug-acb2c3.log'
mkdirSync('/workspace/.cursor', { recursive: true })

function log(hypothesisId: string, message: string, data: Record<string, unknown>) {
  appendFileSync(
    LOG,
    JSON.stringify({
      sessionId: 'acb2c3',
      hypothesisId,
      location: 'debug-magenta-overpower.mts',
      message,
      data,
      timestamp: Date.now(),
    }) + '\n',
  )
}

function decodePngFull(buf: Buffer) {
  let w = 0
  let h = 0
  let ctype = 2
  const idats: Buffer[] = []
  let o = 8
  while (o < buf.length) {
    const len = buf.readUInt32BE(o)
    const type = buf.toString('ascii', o + 4, o + 8)
    const data = buf.subarray(o + 8, o + 8 + len)
    if (type === 'IHDR') {
      w = data.readUInt32BE(0)
      h = data.readUInt32BE(4)
      ctype = data[9]
    }
    if (type === 'IDAT') idats.push(Buffer.from(data))
    if (type === 'IEND') break
    o += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idats))
  const bpp = ctype === 6 ? 4 : 3
  const stride = 1 + w * bpp
  const out = Buffer.alloc(w * h * bpp)
  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c
    const pa = Math.abs(p - a)
    const pb = Math.abs(p - b)
    const pc = Math.abs(p - c)
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
  }
  for (let y = 0; y < h; y++) {
    const f = raw[y * stride]
    const src = raw.subarray(y * stride + 1, (y + 1) * stride)
    const dst = out.subarray(y * w * bpp, (y + 1) * w * bpp)
    for (let i = 0; i < w * bpp; i++) {
      const x = src[i]
      const a = i >= bpp ? dst[i - bpp] : 0
      const b = y > 0 ? out[(y - 1) * w * bpp + i] : 0
      const c = y > 0 && i >= bpp ? out[(y - 1) * w * bpp + i - bpp] : 0
      let v = x
      if (f === 1) v = (x + a) & 255
      else if (f === 2) v = (x + b) & 255
      else if (f === 3) v = (x + ((a + b) >> 1)) & 255
      else if (f === 4) v = (x + paeth(a, b, c)) & 255
      dst[i] = v
    }
  }
  const pixels: Rgb[] = new Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const off = i * bpp
    pixels[i] = { r: out[off], g: out[off + 1], b: out[off + 2] }
  }
  return { w, h, pixels }
}

function isMagentaPred(c: Rgb): boolean {
  // Saturated magenta-ish display: high R, low G, elevated B, R-G gap
  return c.r > 160 && c.g < 140 && c.b > 90 && c.r - c.g > 40 && c.b > c.g - 10
}

function isSkinTarget(c: Rgb): boolean {
  return (
    c.r > 130 &&
    c.r < 240 &&
    c.g > 90 &&
    c.g < 210 &&
    c.b > 70 &&
    c.b < 190 &&
    c.r > c.g &&
    c.g >= c.b - 20
  )
}

function magCount(stack: FilamentId[]) {
  return stack.filter((s) => s === 'magenta').length
}

function summarize(
  label: string,
  cells: { stack: FilamentId[]; predicted: Rgb; target: Rgb; error: number }[],
  pixels: Rgb[],
) {
  let magPred = 0
  let skinCells = 0
  let skinMagPred = 0
  let sumM = 0
  let sumA = 0
  let skinSumM = 0
  let skinSumA = 0
  let meanDe = 0
  for (let i = 0; i < cells.length; i++) {
    const p = cells[i].predicted
    meanDe += cells[i].error
    const m = magCount(cells[i].stack)
    sumM += m
    sumA += rgbToLab(p)[1]
    if (isMagentaPred(p)) magPred++
    if (isSkinTarget(pixels[i])) {
      skinCells++
      skinSumM += m
      skinSumA += rgbToLab(p)[1]
      if (isMagentaPred(p)) skinMagPred++
    }
  }
  const n = cells.length
  return {
    label,
    magPred,
    magPredPct: +((100 * magPred) / n).toFixed(2),
    skinCells,
    skinMagPred,
    skinMagPredPct: skinCells
      ? +((100 * skinMagPred) / skinCells).toFixed(2)
      : 0,
    meanM: +(sumM / n).toFixed(3),
    meanA: +(sumA / n).toFixed(2),
    skinMeanM: skinCells ? +(skinSumM / skinCells).toFixed(3) : 0,
    skinMeanA: skinCells ? +(skinSumA / skinCells).toFixed(2) : 0,
    meanDe: +(meanDe / n).toFixed(2),
  }
}

// Synthetic portrait patch: warm skin field + white
function makeSkinPatch(w: number, h: number): Rgb[] {
  const pixels: Rgb[] = new Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1)
      const v = y / (h - 1)
      // left cheek warm → right lighter
      pixels[y * w + x] = {
        r: Math.round(170 + 50 * u + 10 * Math.sin(v * 6)),
        g: Math.round(110 + 40 * u),
        b: Math.round(95 + 25 * u),
      }
    }
  }
  return pixels
}

function runPipeline(
  pixels: Rgb[],
  width: number,
  mixLayers: number,
  cellMm: number,
) {
  const height = Math.round(pixels.length / width)
  const solved = solveGrid(pixels, {
    mixLayers,
    whiteBackingLayers: 2,
    firstLayer: DEFAULT_FIRST_LAYER,
    filaments: DEFAULT_FILAMENTS,
    width,
  })
  const optimized = optimizeLayerSwaps(solved, DEFAULT_FILAMENTS, 2)
  const consolidated = consolidateCellStacks(
    optimized,
    width,
    height,
    cellMm,
    DEFAULT_FILAMENTS,
  )
  return { solved, optimized, consolidated, height }
}

// --- H1: consolidate effect on skin patch ---
{
  const w = 80
  const h = 60
  const pixels = makeSkinPatch(w, h)
  for (const L of [5, 12]) {
    const { optimized, consolidated } = runPipeline(pixels, w, L, 0.3)
    const before = summarize(`L${L}-pre`, optimized, pixels)
    const after = summarize(`L${L}-post`, consolidated, pixels)
    log('H1', 'consolidate effect on synthetic skin', { before, after })
    console.log('H1', before)
    console.log('H1', after)
  }
}

// --- H2/H3: face region from user previews (already Expected output) ---
{
  const paths = [
    [
      'img1',
      '/home/ubuntu/.cursor/projects/workspace/assets/bc9ebd96-5244-4e53-86ad-54df34b02bd1.png',
    ],
    [
      'img2',
      '/home/ubuntu/.cursor/projects/workspace/assets/0caf253c-b9e5-4923-a872-87e5e868c9f6.png',
    ],
  ] as const
  for (const [name, p] of paths) {
    const { w, h, pixels } = decodePngFull(readFileSync(p))
    let mag = 0
    let skin = 0
    let skinMag = 0
    let sumA = 0
    let skinA = 0
    for (const c of pixels) {
      sumA += rgbToLab(c)[1]
      if (isMagentaPred(c)) mag++
      if (isSkinTarget(c)) {
        skin++
        skinA += rgbToLab(c)[1]
        // among skin-colored targets in the EXPECTED image, how magenta-looking
        if (c.r - c.g > 50 && c.b > c.g - 5) skinMag++
      }
    }
    const stats = {
      name,
      w,
      h,
      magPred: mag,
      magPct: +((100 * mag) / (w * h)).toFixed(2),
      meanA: +(sumA / (w * h)).toFixed(2),
      skin,
      skinMag,
      skinMeanA: skin ? +(skinA / skin).toFixed(2) : 0,
    }
    log('H0', 'user preview magenta stats', stats)
    console.log('H0 user preview', stats)
  }
}

// --- H2: dither picks high-M second for cheek ---
{
  const cheek = { r: 200, g: 130, b: 115 }
  for (const L of [5, 12]) {
    // 1x32 row to see dither oscillation
    const pixels = Array.from({ length: 32 }, () => ({ ...cheek }))
    const cells = solveGrid(pixels, {
      mixLayers: L,
      whiteBackingLayers: 2,
      firstLayer: DEFAULT_FIRST_LAYER,
      filaments: DEFAULT_FILAMENTS,
      width: 32,
    })
    const ms = cells.map((c) => magCount(c.stack))
    const magPred = cells.filter((c) => isMagentaPred(c.predicted)).length
    log('H2', 'dither row cheek-warm', {
      L,
      ms,
      uniqueM: [...new Set(ms)],
      meanM: ms.reduce((a, b) => a + b, 0) / ms.length,
      magPred,
    })
    console.log('H2 L' + L, 'M counts', ms.join(''), 'magPred', magPred)
  }
}

// --- H4: white shirt at high layers ---
{
  const white = { r: 235, g: 235, b: 240 }
  for (const L of [5, 12]) {
    const cells = solveGrid(Array.from({ length: 64 }, () => ({ ...white })), {
      mixLayers: L,
      whiteBackingLayers: 2,
      firstLayer: DEFAULT_FIRST_LAYER,
      filaments: DEFAULT_FILAMENTS,
      width: 8,
    })
    const withM = cells.filter((c) => magCount(c.stack) > 0).length
    log('H4', 'white field magenta contamination', {
      L,
      withM,
      sample: cells[0].stack.join(','),
      pred: cells[0].predicted,
      de: cells[0].error,
    })
    console.log('H4 L' + L, 'cellsWithM', withM, 'sample', cells[0].stack)
  }
}

console.log('logged to', LOG)
