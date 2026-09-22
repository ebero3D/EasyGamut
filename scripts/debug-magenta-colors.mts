import { readFileSync, appendFileSync } from 'fs'
import { inflateSync } from 'zlib'
import {
  DEFAULT_FILAMENTS,
  type FilamentId,
  type Rgb,
} from '../src/lib/color/filaments.ts'
import { predictStackColor, rgbToLab, deltaE } from '../src/lib/color/forwardModel.ts'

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

function isMag(c: Rgb) {
  return c.r > 160 && c.g < 140 && c.b > 90 && c.r - c.g > 40 && c.b > c.g - 10
}

const img2 = decodePngFull(
  readFileSync(
    '/home/ubuntu/.cursor/projects/workspace/assets/0caf253c-b9e5-4923-a872-87e5e868c9f6.png',
  ),
)
const img1 = decodePngFull(
  readFileSync(
    '/home/ubuntu/.cursor/projects/workspace/assets/bc9ebd96-5244-4e53-86ad-54df34b02bd1.png',
  ),
)

const hist = new Map<string, number>()
const samples: Rgb[] = []
for (const c of img2.pixels) {
  if (!isMag(c)) continue
  const key = `${c.r},${c.g},${c.b}`
  hist.set(key, (hist.get(key) || 0) + 1)
}
const top = [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)
console.log('img2 top magenta predicted colors:')
for (const [k, n] of top) {
  const [r, g, b] = k.split(',').map(Number)
  const lab = rgbToLab({ r, g, b })
  console.log(n, k, `a*${lab[1].toFixed(0)} b*${lab[2].toFixed(0)}`)
  samples.push({ r, g, b })
}

console.log('\nimg1 top magenta:')
const hist1 = new Map<string, number>()
for (const c of img1.pixels) {
  if (!isMag(c)) continue
  const key = `${c.r},${c.g},${c.b}`
  hist1.set(key, (hist1.get(key) || 0) + 1)
}
for (const [k, n] of [...hist1.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)) {
  const [r, g, b] = k.split(',').map(Number)
  const lab = rgbToLab({ r, g, b })
  console.log(n, k, `a*${lab[1].toFixed(0)} b*${lab[2].toFixed(0)}`)
}

function findStacks(target: Rgb, L: number, tol: number) {
  const ids: FilamentId[] = ['cyan', 'magenta', 'yellow', 'black', 'white']
  const hits: { counts: string; pred: Rgb; d: number }[] = []
  function rec(i: number, rem: number, cur: Record<string, number>) {
    if (i === ids.length - 1) {
      cur[ids[i]] = rem
      const stack: FilamentId[] = []
      for (const id of ids) for (let k = 0; k < cur[id]; k++) stack.push(id)
      const pred = predictStackColor(stack, DEFAULT_FILAMENTS)
      const d = deltaE(pred, target)
      if (d <= tol)
        hits.push({
          counts: `C${cur.cyan}M${cur.magenta}Y${cur.yellow}K${cur.black}W${cur.white}`,
          pred,
          d,
        })
      return
    }
    for (let v = 0; v <= rem; v++) {
      cur[ids[i]] = v
      rec(i + 1, rem - v, cur)
    }
  }
  rec(0, L, { cyan: 0, magenta: 0, yellow: 0, black: 0, white: 0 })
  hits.sort((a, b) => a.d - b.d)
  return hits.slice(0, 5)
}

console.log('\nStacks matching top img2 magenta colors @ L12:')
for (const s of samples.slice(0, 8)) {
  const hits = findStacks(s, 12, 6)
  console.log(
    'target',
    s,
    'hits',
    hits
      .map(
        (h) =>
          `${h.counts} ΔE${h.d.toFixed(1)} pred${JSON.stringify(h.pred)}`,
      )
      .join(' | ') || 'NONE',
  )
}

appendFileSync(
  '/workspace/.cursor/debug-acb2c3.log',
  JSON.stringify({
    sessionId: 'acb2c3',
    hypothesisId: 'H5',
    location: 'debug-magenta-colors.mts',
    message: 'top magenta colors in user 12-layer preview',
    data: { top: top.slice(0, 15), img1Top: [...hist1.entries()].sort((a,b)=>b[1]-a[1]).slice(0,8) },
    timestamp: Date.now(),
  }) + '\n',
)
