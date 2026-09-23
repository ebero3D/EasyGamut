import { DEFAULT_FILAMENTS, type FilamentId, type Rgb } from '../src/lib/color/filaments.ts'
import { DEFAULT_FIRST_LAYER } from '../src/lib/color/firstLayer.ts'
import { solveCell } from '../src/lib/color/stackSolver.ts'
import { predictStackColor, rgbToLab, deltaE } from '../src/lib/color/forwardModel.ts'

const skins: { name: string; rgb: Rgb }[] = [
  { name: 'light-skin', rgb: { r: 220, g: 175, b: 145 } },
  { name: 'mid-skin', rgb: { r: 190, g: 140, b: 110 } },
  { name: 'cheek-warm', rgb: { r: 200, g: 130, b: 115 } },
  { name: 'forehead', rgb: { r: 210, g: 160, b: 130 } },
  { name: 'shadow', rgb: { r: 140, g: 95, b: 80 } },
  { name: 'shirt-white', rgb: { r: 235, g: 235, b: 240 } },
  { name: 'neutral-grey', rgb: { r: 180, g: 180, b: 180 } },
]

function counts(stack: FilamentId[]) {
  const c: Record<string, number> = {
    cyan: 0,
    magenta: 0,
    yellow: 0,
    black: 0,
    white: 0,
  }
  for (const id of stack) c[id]++
  return c
}

function magFrac(stack: FilamentId[]) {
  return stack.filter((s) => s === 'magenta').length / stack.length
}

for (const layers of [5, 8, 10, 12]) {
  console.log('\n=== mixLayers', layers, '===')
  for (const s of skins) {
    const r = solveCell(s.rgb, {
      mixLayers: layers,
      blackBackingLayers: 2,
      firstLayer: DEFAULT_FIRST_LAYER,
      filaments: DEFAULT_FILAMENTS,
    })
    const ct = counts(r.stack)
    const labT = rgbToLab(s.rgb)
    const labP = rgbToLab(r.predicted)
    console.log(
      s.name.padEnd(12),
      'pred',
      r.predicted,
      'ΔE',
      r.error.toFixed(1),
      'M%',
      (magFrac(r.stack) * 100).toFixed(0),
      `C${ct.cyan}M${ct.magenta}Y${ct.yellow}K${ct.black}W${ct.white}`,
      `a* t${labT[1].toFixed(0)} p${labP[1].toFixed(0)}`,
    )
  }
}

function topN(target: Rgb, layers: number, n: number) {
  const ids: FilamentId[] = ['cyan', 'magenta', 'yellow', 'black', 'white']
  type E = { counts: Record<FilamentId, number>; pred: Rgb; d: number }
  const entries: E[] = []
  function rec(i: number, rem: number, cur: Record<FilamentId, number>) {
    if (i === ids.length - 1) {
      cur[ids[i]] = rem
      const stack: FilamentId[] = []
      for (const id of ids) for (let k = 0; k < cur[id]; k++) stack.push(id)
      const pred = predictStackColor(stack, DEFAULT_FILAMENTS)
      entries.push({ counts: { ...cur }, pred, d: deltaE(pred, target) })
      return
    }
    for (let v = 0; v <= rem; v++) {
      cur[ids[i]] = v
      rec(i + 1, rem - v, cur)
    }
  }
  rec(0, layers, { cyan: 0, magenta: 0, yellow: 0, black: 0, white: 0 })
  entries.sort((a, b) => a.d - b.d)
  return entries.slice(0, n)
}

const target = { r: 200, g: 130, b: 115 }
console.log('\n=== top palette for cheek-warm ===')
for (const L of [5, 12]) {
  console.log('layers', L)
  for (const e of topN(target, L, 12)) {
    const c = e.counts
    console.log(
      `  ΔE ${e.d.toFixed(2)} C${c.cyan}M${c.magenta}Y${c.yellow}K${c.black}W${c.white} pred`,
      e.pred,
    )
  }
}

for (const L of [5, 12]) {
  const all = topN(target, L, 99999)
  const best = all[0].d
  const near = all.filter((e) => e.d <= best + 5)
  const highM = near.filter((e) => e.counts.magenta / L >= 0.25)
  const lowM = near.filter((e) => e.counts.magenta / L <= 0.1)
  console.log(
    `L${L} near(ΔE<=best+5)=${near.length} highM(>=25%)=${highM.length} lowM(<=10%)=${lowM.length} best=M${all[0].counts.magenta} ΔE${best.toFixed(2)}`,
  )
}

// Compare Y+W vs M+Y mixes for skin appearance
console.log('\n=== physical predictions for skin-like fractions ===')
for (const L of [5, 12]) {
  const combos = [
    [0, 1, 1, 0, L - 2],
    [0, 1, 2, 0, L - 3],
    [0, 2, 2, 0, L - 4],
    [0, 0, 2, 0, L - 2],
    [0, 1, 0, 0, L - 1],
    [0, 3, 3, 0, L - 6],
  ]
  for (const [c, m, y, k, w] of combos) {
    if (c + m + y + k + w !== L || w < 0) continue
    const stack: FilamentId[] = []
    for (let i = 0; i < c; i++) stack.push('cyan')
    for (let i = 0; i < m; i++) stack.push('magenta')
    for (let i = 0; i < y; i++) stack.push('yellow')
    for (let i = 0; i < k; i++) stack.push('black')
    for (let i = 0; i < w; i++) stack.push('white')
    const pred = predictStackColor(stack, DEFAULT_FILAMENTS)
    const d = deltaE(pred, target)
    const lab = rgbToLab(pred)
    console.log(
      `L${L} C${c}M${m}Y${y}K${k}W${w}`,
      pred,
      `ΔE${d.toFixed(1)} a*${lab[1].toFixed(0)} b*${lab[2].toFixed(0)}`,
    )
  }
}
