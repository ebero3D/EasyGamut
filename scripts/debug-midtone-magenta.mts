import {
  DEFAULT_FILAMENTS,
  type FilamentId,
  type Rgb,
} from '../src/lib/color/filaments.ts'
import { DEFAULT_FIRST_LAYER } from '../src/lib/color/firstLayer.ts'
import { solveCell, solveGrid } from '../src/lib/color/stackSolver.ts'
import {
  predictStackColor,
  rgbToLab,
  deltaE,
} from '../src/lib/color/forwardModel.ts'
import { appendFileSync } from 'fs'

const LOG = '/workspace/.cursor/debug-acb2c3.log'
function log(message: string, data: Record<string, unknown>) {
  appendFileSync(
    LOG,
    JSON.stringify({
      sessionId: 'acb2c3',
      hypothesisId: 'H6',
      location: 'debug-midtone-magenta.mts',
      message,
      data,
      timestamp: Date.now(),
    }) + '\n',
  )
}

function hue(a: number, b: number) {
  return (Math.atan2(b, a) * 180) / Math.PI
}

function solve(rgb: Rgb, L: number) {
  return solveCell(rgb, {
    mixLayers: L,
    blackBackingLayers: 2,
    firstLayer: DEFAULT_FIRST_LAYER,
    filaments: DEFAULT_FILAMENTS,
  })
}

function counts(stack: FilamentId[]) {
  const c = { C: 0, M: 0, Y: 0, K: 0, W: 0 }
  for (const id of stack) {
    if (id === 'cyan') c.C++
    else if (id === 'magenta') c.M++
    else if (id === 'yellow') c.Y++
    else if (id === 'black') c.K++
    else c.W++
  }
  return `C${c.C}M${c.M}Y${c.Y}K${c.K}W${c.W}`
}

// Sweep midtone skin-like colors
console.log('=== midtone sweep L5 vs L12 ===')
const rows: Record<string, unknown>[] = []
for (let r = 150; r <= 210; r += 10) {
  for (let g = 100; g <= 160; g += 10) {
    for (let b = 90; b <= 140; b += 10) {
      if (!(r > g && g >= b - 15)) continue
      const rgb = { r, g, b }
      const a5 = solve(rgb, 5)
      const a12 = solve(rgb, 12)
      const labT = rgbToLab(rgb)
      const lab5 = rgbToLab(a5.predicted)
      const lab12 = rgbToLab(a12.predicted)
      const pink5 = a5.predicted.r - a5.predicted.g > 45 && a5.predicted.b > a5.predicted.g - 15
      const pink12 =
        a12.predicted.r - a12.predicted.g > 45 &&
        a12.predicted.b > a12.predicted.g - 15
      // "magenta cast": prediction hue much lower (more magenta) than target
      const hT = hue(labT[1], labT[2])
      const h12 = hue(lab12[1], lab12[2])
      let dh = Math.abs(h12 - hT)
      if (dh > 180) dh = 360 - dh
      const magentaCast = h12 < hT - 8 && lab12[1] > 15
      if (pink12 || magentaCast || (pink12 && !pink5)) {
        const row = {
          rgb,
          L5: counts(a5.stack),
          p5: a5.predicted,
          L12: counts(a12.stack),
          p12: a12.predicted,
          hT: +hT.toFixed(0),
          h12: +h12.toFixed(0),
          dh: +dh.toFixed(0),
          pink12,
          magentaCast,
        }
        rows.push(row)
        if (rows.length <= 25) {
          console.log(
            rgb,
            'L5',
            counts(a5.stack),
            a5.predicted,
            'L12',
            counts(a12.stack),
            a12.predicted,
            `hue ${hT.toFixed(0)}→${h12.toFixed(0)}`,
          )
        }
      }
    }
  }
}
console.log('flagged midtones', rows.length)
log('midtone magenta-cast count', { flagged: rows.length, sample: rows.slice(0, 15) })

// Hue-aware picker prototype: among entries within ΔE band, minimize hue error
function pickHueAware(target: Rgb, layers: number) {
  const ids: FilamentId[] = ['cyan', 'magenta', 'yellow', 'black', 'white']
  const tLab = rgbToLab(target)
  const th = hue(tLab[1], tLab[2])
  let bestD = Infinity
  type Cand = {
    counts: Record<FilamentId, number>
    pred: Rgb
    d: number
    score: number
  }
  const cands: Cand[] = []
  function rec(i: number, rem: number, cur: Record<FilamentId, number>) {
    if (i === 4) {
      cur.white = rem
      const stack: FilamentId[] = []
      for (const id of ids) for (let k = 0; k < cur[id]; k++) stack.push(id)
      const pred = predictStackColor(stack, DEFAULT_FILAMENTS)
      const d = deltaE(pred, target)
      if (d < bestD) bestD = d
      const lab = rgbToLab(pred)
      let dh = Math.abs(hue(lab[1], lab[2]) - th)
      if (dh > 180) dh = 360 - dh
      // Chroma undershoot/overshoot on a* toward magenta
      const aOver = Math.max(0, lab[1] - tLab[1])
      // Prefer more yellow when target is warm (b*>10)
      const yBias =
        tLab[2] > 10 ? Math.max(0, (cur.magenta - cur.yellow) / layers) * 8 : 0
      const score = d + dh * 0.35 + aOver * 0.3 + yBias
      cands.push({ counts: { ...cur }, pred, d, score })
      return
    }
    for (let v = 0; v <= rem; v++) {
      cur[ids[i]] = v
      rec(i + 1, rem - v, cur)
    }
  }
  rec(0, layers, { cyan: 0, magenta: 0, yellow: 0, black: 0, white: 0 })
  // Only consider near-best ΔE so we don't sacrifice accuracy
  const near = cands.filter((c) => c.d <= bestD + 6)
  near.sort((a, b) => a.score - b.score || a.d - b.d)
  return { bestD, pick: near[0], labBest: cands.sort((a, b) => a.d - b.d)[0] }
}

console.log('\n=== hue-aware vs lab-best for problem midtones ===')
const problems: Rgb[] = [
  { r: 170, g: 120, b: 115 },
  { r: 180, g: 125, b: 120 },
  { r: 160, g: 110, b: 105 },
  { r: 200, g: 130, b: 115 },
  { r: 190, g: 140, b: 110 },
  { r: 210, g: 160, b: 140 },
  { r: 235, g: 235, b: 240 },
]
for (const rgb of problems) {
  const lab = solve(rgb, 12)
  const hueP = pickHueAware(rgb, 12)
  const lc = counts(lab.stack)
  const hc = `C${hueP.pick.counts.cyan}M${hueP.pick.counts.magenta}Y${hueP.pick.counts.yellow}K${hueP.pick.counts.black}W${hueP.pick.counts.white}`
  console.log(
    rgb,
    'lab',
    lc,
    lab.predicted,
    `ΔE${lab.error.toFixed(1)}`,
    '| hue',
    hc,
    hueP.pick.pred,
    `ΔE${hueP.pick.d.toFixed(1)} score${hueP.pick.score.toFixed(1)}`,
  )
}

// White ink contamination with hue-aware / chroma gate
console.log('\n=== neutrals with ink penalty idea ===')
for (const rgb of [
  { r: 235, g: 235, b: 240 },
  { r: 200, g: 200, b: 205 },
  { r: 180, g: 180, b: 185 },
]) {
  const [L, a, b] = rgbToLab(rgb)
  const chroma = Math.hypot(a, b)
  console.log(rgb, `L${L.toFixed(0)} C${chroma.toFixed(1)} lab-best`, counts(solve(rgb, 12).stack), solve(rgb, 12).predicted)
}
