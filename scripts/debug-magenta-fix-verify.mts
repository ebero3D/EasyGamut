import { readFileSync, writeFileSync, appendFileSync } from 'fs'
import { PNG } from 'pngjs'
import { DEFAULT_FILAMENTS, type FilamentId, type Rgb } from '../src/lib/color/filaments.ts'
import { deltaE } from '../src/lib/color/forwardModel.ts'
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
function countsKey(stack: FilamentId[]) {
  const c: Record<string, number> = {
    cyan: 0,
    magenta: 0,
    yellow: 0,
    black: 0,
    white: 0,
  }
  for (const id of stack) c[id]++
  return JSON.stringify(c)
}

const src = loadPng('/tmp/chromasheet-atlas-source.png')
const row: Rgb[] = []
for (let x = 0; x < src.w; x++) row.push(src.pixels[8 * src.w + x])
const opts = {
  mixLayers: 10,
  backingLayers: 2,
  firstLayer: DEFAULT_FIRST_LAYER,
  filaments: DEFAULT_FILAMENTS,
}
const noD = solveGrid(row, { ...opts, ditherStrength: 0 })
const dith = solveGrid(row, { ...opts, width: row.length, ditherStrength: 1 })

function plateau(
  cells: { stack: FilamentId[]; predicted: Rgb }[],
  x0: number,
  x1: number,
) {
  const runs: { key: string; len: number; rgb: Rgb }[] = []
  let run = 1
  let key = countsKey(cells[x0].stack)
  for (let x = x0 + 1; x < x1; x++) {
    const k = countsKey(cells[x].stack)
    if (k === key) run++
    else {
      runs.push({ key, len: run, rgb: cells[x - 1].predicted })
      key = k
      run = 1
    }
  }
  runs.push({ key, len: run, rgb: cells[x1 - 1].predicted })
  runs.sort((a, b) => b.len - a.len)
  let maxJ = 0
  for (let x = x0 + 1; x < x1; x++)
    maxJ = Math.max(maxJ, deltaE(cells[x].predicted, cells[x - 1].predicted))
  return {
    maxPlateau: runs[0],
    top3: runs.slice(0, 3).map((r) => ({ len: r.len, key: r.key })),
    maxJump: +maxJ.toFixed(1),
  }
}

const zones: [string, number, number][] = [
  ['yellow', Math.floor(src.w * 0.15), Math.floor(src.w * 0.35)],
  ['cyanBlue', Math.floor(src.w * 0.45), Math.floor(src.w * 0.6)],
  ['blueViolet', Math.floor(src.w * 0.6), Math.floor(src.w * 0.75)],
  ['violetMag', Math.floor(src.w * 0.75), Math.floor(src.w * 0.92)],
  ['rightMag', Math.floor(src.w * 0.85), src.w],
]
console.log('NO DITHER plateaus:')
for (const [n, a, b] of zones) console.log(n, plateau(noD, a, b))
console.log('\nDITHERED plateaus:')
for (const [n, a, b] of zones) console.log(n, plateau(dith, a, b))

const atlasH = Math.min(160, src.h)
const pix: Rgb[] = []
for (let y = 0; y < atlasH; y++)
  for (let x = 0; x < src.w; x++) pix.push(src.pixels[y * src.w + x])
console.log('\nsolving atlas', src.w, atlasH)
const solved = solveGrid(pix, { ...opts, width: src.w, ditherStrength: 1 })

function optical(colors: Rgb[], width: number, height: number) {
  const out: Rgb[] = new Array(colors.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0,
        g = 0,
        b = 0,
        w = 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx,
            ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const c = colors[ny * width + nx]
          const weight =
            dx === 0 && dy === 0 ? 6 : dy === 0 ? 3 - Math.abs(dx) : 1
          r += c.r * weight
          g += c.g * weight
          b += c.b * weight
          w += weight
        }
      }
      out[y * width + x] = {
        r: Math.round(r / w),
        g: Math.round(g / w),
        b: Math.round(b / w),
      }
    }
  }
  return out
}
const raw = solved.map((c) => c.predicted)
const mix = optical(raw, src.w, atlasH)
const png = new PNG({ width: src.w, height: atlasH * 2 })
for (let y = 0; y < atlasH; y++) {
  for (let x = 0; x < src.w; x++) {
    const i = y * src.w + x
    const o1 = (y * src.w + x) * 4
    const o2 = ((y + atlasH) * src.w + x) * 4
    const t = pix[i]
    const p = mix[i]
    png.data[o1] = t.r
    png.data[o1 + 1] = t.g
    png.data[o1 + 2] = t.b
    png.data[o1 + 3] = 255
    png.data[o2] = p.r
    png.data[o2 + 1] = p.g
    png.data[o2 + 2] = p.b
    png.data[o2 + 3] = 255
  }
}
writeFileSync(
  '/opt/cursor/artifacts/atlas-magenta-blue-fix.png',
  PNG.sync.write(png),
)
const exp = new PNG({ width: src.w, height: atlasH })
for (let i = 0; i < src.w * atlasH; i++) {
  const o = i * 4
  exp.data[o] = mix[i].r
  exp.data[o + 1] = mix[i].g
  exp.data[o + 2] = mix[i].b
  exp.data[o + 3] = 255
}
writeFileSync(
  '/opt/cursor/artifacts/atlas-expected-magenta-fix.png',
  PNG.sync.write(exp),
)

function jumpStats(pixels: Rgb[]) {
  let big = 0,
    maxJ = 0,
    sum = 0
  for (let i = 1; i < pixels.length; i++) {
    const d = deltaE(pixels[i], pixels[i - 1])
    sum += d
    maxJ = Math.max(maxJ, d)
    if (d >= 12) big++
  }
  return {
    bigJumps12: big,
    maxJump: +maxJ.toFixed(1),
    meanJump: +(sum / (pixels.length - 1)).toFixed(2),
  }
}
const top = mix.slice(0, src.w)
console.log('optical top jumps', jumpStats(top))
console.log('zones optical', {
  yellow: jumpStats(
    top.slice(Math.floor(src.w * 0.15), Math.floor(src.w * 0.35)),
  ),
  cyanBlue: jumpStats(
    top.slice(Math.floor(src.w * 0.45), Math.floor(src.w * 0.6)),
  ),
  violetMag: jumpStats(
    top.slice(Math.floor(src.w * 0.75), Math.floor(src.w * 0.92)),
  ),
  rightMag: jumpStats(top.slice(Math.floor(src.w * 0.85))),
})

appendFileSync(
  '/workspace/.cursor/debug-acb2c3.log',
  JSON.stringify({
    sessionId: 'acb2c3',
    runId: 'magenta-fix-verify',
    hypothesisId: 'H1-H2-H3',
    message: 'after even-binary + continuity',
    data: {
      noD_violetMag: plateau(
        noD,
        Math.floor(src.w * 0.75),
        Math.floor(src.w * 0.92),
      ),
      noD_cyanBlue: plateau(
        noD,
        Math.floor(src.w * 0.45),
        Math.floor(src.w * 0.6),
      ),
      noD_blueViolet: plateau(
        noD,
        Math.floor(src.w * 0.6),
        Math.floor(src.w * 0.75),
      ),
      opticalJumps: jumpStats(top),
    },
    timestamp: Date.now(),
  }) + '\n',
)
console.log('wrote artifacts')
