import {
  DEFAULT_FILAMENTS,
  type FilamentId,
  type Rgb,
} from '../src/lib/color/filaments.ts'
import { predictStackColor, rgbToLab, deltaE } from '../src/lib/color/forwardModel.ts'

function hue(a: number, b: number) {
  return (Math.atan2(b, a) * 180) / Math.PI
}

const cheek: Rgb = { r: 200, g: 130, b: 115 }
const tLab = rgbToLab(cheek)
const th = hue(tLab[1], tLab[2])
console.log(
  'cheek lab',
  tLab.map((x) => +x.toFixed(1)),
  'hue',
  th.toFixed(1),
)

const ids: FilamentId[] = ['cyan', 'magenta', 'yellow', 'black', 'white']
type E = {
  c: string
  pred: Rgb
  d: number
  a: number
  b: number
  h: number
  m: number
  y: number
}
const all: E[] = []
function rec(i: number, rem: number, cur: Record<string, number>) {
  if (i === 4) {
    cur.white = rem
    const stack: FilamentId[] = []
    for (const id of ids) for (let k = 0; k < cur[id]; k++) stack.push(id)
    const pred = predictStackColor(stack, DEFAULT_FILAMENTS)
    const lab = rgbToLab(pred)
    all.push({
      c: `C${cur.cyan}M${cur.magenta}Y${cur.yellow}K${cur.black}W${cur.white}`,
      pred,
      d: deltaE(pred, cheek),
      a: lab[1],
      b: lab[2],
      h: hue(lab[1], lab[2]),
      m: cur.magenta,
      y: cur.yellow,
    })
    return
  }
  for (let v = 0; v <= rem; v++) {
    cur[ids[i]] = v
    rec(i + 1, rem - v, cur)
  }
}
rec(0, 12, { cyan: 0, magenta: 0, yellow: 0, black: 0, white: 0 })
all.sort((a, b) => a.d - b.d)
console.log('\nTop 15 by ΔE:')
for (const e of all.slice(0, 15)) {
  let dh = Math.abs(e.h - th)
  if (dh > 180) dh = 360 - dh
  console.log(
    `ΔE${e.d.toFixed(2)} ${e.c} pred`,
    e.pred,
    `a${e.a.toFixed(0)} b${e.b.toFixed(0)} hue${e.h.toFixed(0)} hueErr${dh.toFixed(0)}`,
  )
}

const scored = all
  .map((e) => {
    let dh = Math.abs(e.h - th)
    if (dh > 180) dh = 360 - dh
    // Also lightly prefer not overshooting a*
    const aOver = Math.max(0, e.a - tLab[1])
    const score = e.d + dh * 0.4 + aOver * 0.25
    return { ...e, dh, aOver, score }
  })
  .sort((a, b) => a.score - b.score)

console.log('\nTop 10 by ΔE+0.4*hueErr+0.25*aOver:')
for (const e of scored.slice(0, 10)) {
  console.log(
    `score${e.score.toFixed(2)} ΔE${e.d.toFixed(2)} hueErr${e.dh.toFixed(0)} aOver${e.aOver.toFixed(1)} ${e.c} pred`,
    e.pred,
  )
}

// Also show C0M2Y6 vs C0M3Y5 vs C2M4Y5
for (const want of ['C0M2Y6K1W3', 'C0M3Y5K1W3', 'C2M4Y5K0W1', 'C0M3Y6K1W2', 'C1M3Y6K0W2']) {
  const e = all.find((x) => x.c === want)
  if (!e) continue
  let dh = Math.abs(e.h - th)
  if (dh > 180) dh = 360 - dh
  console.log(`pick ${want} ΔE${e.d.toFixed(2)} hueErr${dh.toFixed(0)} a${e.a.toFixed(0)} b${e.b.toFixed(0)}`, e.pred)
}
