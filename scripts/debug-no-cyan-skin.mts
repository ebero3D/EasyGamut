import {
  DEFAULT_FILAMENTS,
  type FilamentId,
  type Rgb,
} from '../src/lib/color/filaments.ts'
import { predictStackColor, rgbToLab, deltaE } from '../src/lib/color/forwardModel.ts'

function hue(a: number, b: number) {
  return (Math.atan2(b, a) * 180) / Math.PI
}

function bestFor(
  target: Rgb,
  layers: number,
  filter?: (c: Record<FilamentId, number>) => boolean,
) {
  const ids: FilamentId[] = ['cyan', 'magenta', 'yellow', 'black', 'white']
  let best: {
    c: string
    pred: Rgb
    d: number
    h: number
    counts: Record<FilamentId, number>
  } | null = null
  function rec(i: number, rem: number, cur: Record<FilamentId, number>) {
    if (i === 4) {
      cur.white = rem
      if (filter && !filter(cur)) return
      const stack: FilamentId[] = []
      for (const id of ids) for (let k = 0; k < cur[id]; k++) stack.push(id)
      const pred = predictStackColor(stack, DEFAULT_FILAMENTS)
      const d = deltaE(pred, target)
      const lab = rgbToLab(pred)
      if (!best || d < best.d) {
        best = {
          c: `C${cur.cyan}M${cur.magenta}Y${cur.yellow}K${cur.black}W${cur.white}`,
          pred,
          d,
          h: hue(lab[1], lab[2]),
          counts: { ...cur },
        }
      }
      return
    }
    for (let v = 0; v <= rem; v++) {
      cur[ids[i]] = v
      rec(i + 1, rem - v, cur)
    }
  }
  rec(0, layers, { cyan: 0, magenta: 0, yellow: 0, black: 0, white: 0 })
  return best
}

const targets: Rgb[] = [
  { r: 170, g: 120, b: 115 },
  { r: 180, g: 125, b: 120 },
  { r: 160, g: 110, b: 105 },
  { r: 200, g: 130, b: 115 },
  { r: 190, g: 140, b: 110 },
  { r: 220, g: 175, b: 145 },
]

for (const t of targets) {
  const tLab = rgbToLab(t)
  const th = hue(tLab[1], tLab[2])
  const any = bestFor(t, 12)
  const noC = bestFor(t, 12, (c) => c.cyan === 0)
  const yGeM = bestFor(t, 12, (c) => c.cyan === 0 && c.yellow >= c.magenta)
  console.log(
    'tgt',
    t,
    `hue${th.toFixed(0)}`,
    '\n  any ',
    any?.c,
    any?.pred,
    `ΔE${any?.d.toFixed(1)} hue${any?.h.toFixed(0)}`,
    '\n  noC ',
    noC?.c,
    noC?.pred,
    `ΔE${noC?.d.toFixed(1)} hue${noC?.h.toFixed(0)}`,
    '\n  Y≥M ',
    yGeM?.c,
    yGeM?.pred,
    `ΔE${yGeM?.d.toFixed(1)} hue${yGeM?.h.toFixed(0)}`,
  )
}

// Score function candidate evaluation across midtone grid
function scorePick(target: Rgb, layers: number) {
  const ids: FilamentId[] = ['cyan', 'magenta', 'yellow', 'black', 'white']
  const tLab = rgbToLab(target)
  const th = hue(tLab[1], tLab[2])
  const chroma = Math.hypot(tLab[1], tLab[2])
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
      const aOver = Math.max(0, lab[1] - tLab[1])
      // Warm locus (skin/orange/yellow): discourage cyan & M>Y
      const warm = th > 20 && th < 75 && chroma > 6
      const cyanPen = warm ? cur.cyan * (2.2 + layers * 0.05) : 0
      const myPen =
        warm && cur.magenta > cur.yellow
          ? (cur.magenta - cur.yellow) * 1.4
          : 0
      // Near-neutrals: discourage chromatic ink
      const ink = cur.cyan + cur.magenta + cur.yellow
      const neutPen = chroma < 5 ? ink * 1.8 : chroma < 10 ? ink * 0.6 : 0
      const score = d + dh * 0.3 + aOver * 0.25 + cyanPen + myPen + neutPen
      cands.push({ counts: { ...cur }, pred, d, score })
      return
    }
    for (let v = 0; v <= rem; v++) {
      cur[ids[i]] = v
      rec(i + 1, rem - v, cur)
    }
  }
  rec(0, layers, { cyan: 0, magenta: 0, yellow: 0, black: 0, white: 0 })
  const near = cands.filter((c) => c.d <= bestD + 8)
  near.sort((a, b) => a.score - b.score || a.d - b.d)
  return near[0]
}

console.log('\n=== scored picker ===')
for (const t of targets.concat([
  { r: 235, g: 235, b: 240 },
  { r: 200, g: 200, b: 205 },
])) {
  const p = scorePick(t, 12)
  const c = p.counts
  console.log(
    t,
    `C${c.cyan}M${c.magenta}Y${c.yellow}K${c.black}W${c.white}`,
    p.pred,
    `ΔE${p.d.toFixed(1)} score${p.score.toFixed(1)}`,
  )
}
