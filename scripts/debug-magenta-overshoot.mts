/**
 * Deeper probe: a* overshoot, chroma preference, and white contamination.
 */
import { appendFileSync } from 'fs'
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

const LOG = '/workspace/.cursor/debug-acb2c3.log'
function log(hypothesisId: string, message: string, data: Record<string, unknown>) {
  appendFileSync(
    LOG,
    JSON.stringify({
      sessionId: 'acb2c3',
      hypothesisId,
      location: 'debug-magenta-overshoot.mts',
      message,
      data,
      timestamp: Date.now(),
    }) + '\n',
  )
}

function enumerate(layers: number) {
  const ids: FilamentId[] = ['cyan', 'magenta', 'yellow', 'black', 'white']
  const out: { counts: Record<FilamentId, number>; pred: Rgb; lab: [number, number, number] }[] =
    []
  function rec(i: number, rem: number, cur: Record<FilamentId, number>) {
    if (i === ids.length - 1) {
      cur[ids[i]] = rem
      const stack: FilamentId[] = []
      for (const id of ids) for (let k = 0; k < cur[id]; k++) stack.push(id)
      const pred = predictStackColor(stack, DEFAULT_FILAMENTS)
      out.push({ counts: { ...cur }, pred, lab: rgbToLab(pred) })
      return
    }
    for (let v = 0; v <= rem; v++) {
      cur[ids[i]] = v
      rec(i + 1, rem - v, cur)
    }
  }
  rec(0, layers, { cyan: 0, magenta: 0, yellow: 0, black: 0, white: 0 })
  return out
}

function labDist(a: [number, number, number], b: [number, number, number]) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

const targets: { name: string; rgb: Rgb }[] = [
  { name: 'cheek', rgb: { r: 200, g: 130, b: 115 } },
  { name: 'light', rgb: { r: 220, g: 175, b: 145 } },
  { name: 'warm', rgb: { r: 210, g: 150, b: 120 } },
  { name: 'pink-skin', rgb: { r: 210, g: 145, b: 140 } },
]

for (const L of [5, 12]) {
  const pal = enumerate(L)
  for (const t of targets) {
    const tLab = rgbToLab(t.rgb)
    const ranked = pal
      .map((e) => ({
        ...e,
        d: labDist(e.lab, tLab),
        aOver: e.lab[1] - tLab[1],
        mFrac: e.counts.magenta / L,
      }))
      .sort((a, b) => a.d - b.d)

    const best = ranked[0]
    // Among near-best, how many overshoot a*?
    const near = ranked.filter((e) => e.d <= best.d + 4)
    const overshoot = near.filter((e) => e.aOver > 3)
    const lowM = near.filter((e) => e.mFrac <= best.mFrac - 0.08)

    // Alternative: pick min a* overshoot among near, then min d
    const hueSafe = [...near].sort(
      (a, b) =>
        Math.max(0, a.aOver) - Math.max(0, b.aOver) ||
        a.d - b.d ||
        a.counts.magenta - b.counts.magenta,
    )[0]

    log('H3', 'palette a* overshoot for skin', {
      L,
      target: t.name,
      tLab: { L: +tLab[0].toFixed(1), a: +tLab[1].toFixed(1), b: +tLab[2].toFixed(1) },
      best: {
        d: +best.d.toFixed(2),
        aOver: +best.aOver.toFixed(2),
        m: best.counts.magenta,
        y: best.counts.yellow,
        pred: best.pred,
      },
      near: near.length,
      nearOvershoot: overshoot.length,
      lowMNear: lowM.length,
      hueSafe: {
        d: +hueSafe.d.toFixed(2),
        aOver: +hueSafe.aOver.toFixed(2),
        m: hueSafe.counts.magenta,
        y: hueSafe.counts.yellow,
        pred: hueSafe.pred,
      },
    })
    console.log(
      `L${L} ${t.name}: best M${best.counts.magenta}Y${best.counts.yellow} aOver${best.aOver.toFixed(1)} ΔE${best.d.toFixed(1)} | hueSafe M${hueSafe.counts.magenta}Y${hueSafe.counts.yellow} aOver${hueSafe.aOver.toFixed(1)} ΔE${hueSafe.d.toFixed(1)} | near ${near.length} overshoot ${overshoot.length}`,
    )
  }
}

// Neutral lights: best vs ink-free
for (const L of [5, 12]) {
  const pal = enumerate(L)
  for (const rgb of [
    { r: 235, g: 235, b: 240 },
    { r: 245, g: 245, b: 248 },
    { r: 200, g: 200, b: 205 },
  ]) {
    const tLab = rgbToLab(rgb)
    const ranked = pal
      .map((e) => ({ ...e, d: labDist(e.lab, tLab) }))
      .sort((a, b) => a.d - b.d)
    const best = ranked[0]
    const ink =
      best.counts.cyan +
      best.counts.magenta +
      best.counts.yellow +
      best.counts.black
    log('H4', 'neutral best ink', {
      L,
      rgb,
      d: +best.d.toFixed(2),
      counts: best.counts,
      ink,
      pred: best.pred,
    })
    console.log(
      `neutral L${L}`,
      rgb,
      `ink${ink}`,
      best.counts,
      `ΔE${best.d.toFixed(2)}`,
      best.pred,
    )
  }
}

// Simulate face strip: measure mean a* overshoot of chosen vs target
{
  const face: Rgb[] = []
  for (let i = 0; i < 100; i++) {
    const t = i / 99
    face.push({
      r: Math.round(160 + 60 * t),
      g: Math.round(105 + 55 * t),
      b: Math.round(90 + 40 * t),
    })
  }
  for (const L of [5, 12]) {
    const cells = solveGrid(face, {
      mixLayers: L,
      blackBackingLayers: 2,
      firstLayer: DEFAULT_FIRST_LAYER,
      filaments: DEFAULT_FILAMENTS,
      width: 100,
    })
    let aOver = 0
    let mSum = 0
    let magish = 0
    for (let i = 0; i < face.length; i++) {
      const ta = rgbToLab(face[i])[1]
      const pa = rgbToLab(cells[i].predicted)[1]
      aOver += pa - ta
      mSum += cells[i].stack.filter((s) => s === 'magenta').length
      const p = cells[i].predicted
      if (p.r - p.g > 50 && p.b > p.g - 10) magish++
    }
    log('H3', 'face strip a* overshoot', {
      L,
      meanAOver: +(aOver / face.length).toFixed(2),
      meanM: +(mSum / face.length).toFixed(2),
      magish,
    })
    console.log(
      `face strip L${L} meanAOver=${(aOver / face.length).toFixed(2)} meanM=${(mSum / face.length).toFixed(2)} magish=${magish}`,
    )
  }
}
