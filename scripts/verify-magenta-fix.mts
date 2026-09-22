/**
 * Post-fix verification: magenta midtones, neutrals, face strip, synthetic skin.
 */
import { appendFileSync, readFileSync } from 'fs'
import { inflateSync } from 'zlib'
import {
  DEFAULT_FILAMENTS,
  type FilamentId,
  type Rgb,
} from '../src/lib/color/filaments.ts'
import { DEFAULT_FIRST_LAYER } from '../src/lib/color/firstLayer.ts'
import { solveCell, solveGrid } from '../src/lib/color/stackSolver.ts'
import { rgbToLab } from '../src/lib/color/forwardModel.ts'

const LOG = '/workspace/.cursor/debug-acb2c3.log'
function log(message: string, data: Record<string, unknown>) {
  appendFileSync(
    LOG,
    JSON.stringify({
      sessionId: 'acb2c3',
      hypothesisId: 'VERIFY',
      location: 'verify-magenta-fix.mts',
      message,
      data,
      timestamp: Date.now(),
      runId: 'post-fix',
    }) + '\n',
  )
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

function isMagentaPred(c: Rgb) {
  return c.r > 160 && c.g < 140 && c.b > 90 && c.r - c.g > 40 && c.b > c.g - 10
}

function solve(rgb: Rgb, L: number) {
  return solveCell(rgb, {
    mixLayers: L,
    whiteBackingLayers: 2,
    firstLayer: DEFAULT_FIRST_LAYER,
    filaments: DEFAULT_FILAMENTS,
  })
}

console.log('=== problem midtones L12 (should avoid C+M pink) ===')
const midtones: Rgb[] = [
  { r: 170, g: 120, b: 115 },
  { r: 180, g: 125, b: 120 },
  { r: 160, g: 110, b: 105 },
  { r: 200, g: 130, b: 115 },
  { r: 190, g: 140, b: 110 },
  { r: 220, g: 175, b: 145 },
]
const midResults = []
for (const rgb of midtones) {
  const r = solve(rgb, 12)
  const row = {
    rgb,
    stack: counts(r.stack),
    pred: r.predicted,
    de: +r.error.toFixed(2),
    hasCyan: r.stack.includes('cyan'),
    magPred: isMagentaPred(r.predicted),
  }
  midResults.push(row)
  console.log(row.rgb, row.stack, row.pred, `ΔE${row.de}`, 'cyan?', row.hasCyan)
}
log('midtone L12 after fix', { midResults })

console.log('\n=== neutrals L12 ===')
const neutResults = []
for (const rgb of [
  { r: 235, g: 235, b: 240 },
  { r: 200, g: 200, b: 205 },
  { r: 245, g: 245, b: 248 },
]) {
  const r = solve(rgb, 12)
  const ink = r.stack.filter((s) => s !== 'white' && s !== 'black').length
  const row = { rgb, stack: counts(r.stack), pred: r.predicted, ink, de: +r.error.toFixed(2) }
  neutResults.push(row)
  console.log(row)
}
log('neutrals L12 after fix', { neutResults })

console.log('\n=== L5 regression spot check ===')
for (const rgb of midtones) {
  const r = solve(rgb, 5)
  console.log(rgb, counts(r.stack), r.predicted, `ΔE${r.error.toFixed(1)}`)
}

// Face strip magish count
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
      whiteBackingLayers: 2,
      firstLayer: DEFAULT_FIRST_LAYER,
      filaments: DEFAULT_FILAMENTS,
      width: 100,
    })
    let magish = 0
    let cyanCells = 0
    let sumM = 0
    for (const c of cells) {
      if (isMagentaPred(c.predicted)) magish++
      if (c.stack.includes('cyan')) cyanCells++
      sumM += c.stack.filter((s) => s === 'magenta').length
    }
    const row = { L, magish, cyanCells, meanM: +(sumM / cells.length).toFixed(2) }
    console.log('face strip', row)
    log('face strip after fix', row)
  }
}

// Synthetic warm skin field
{
  const w = 80
  const h = 60
  const pixels: Rgb[] = new Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1)
      const v = y / (h - 1)
      pixels[y * w + x] = {
        r: Math.round(170 + 50 * u + 10 * Math.sin(v * 6)),
        g: Math.round(110 + 40 * u),
        b: Math.round(95 + 25 * u),
      }
    }
  }
  for (const L of [5, 12]) {
    const cells = solveGrid(pixels, {
      mixLayers: L,
      whiteBackingLayers: 2,
      firstLayer: DEFAULT_FIRST_LAYER,
      filaments: DEFAULT_FILAMENTS,
      width: w,
    })
    let magPred = 0
    let cyanCells = 0
    let meanDe = 0
    let meanA = 0
    for (let i = 0; i < cells.length; i++) {
      if (isMagentaPred(cells[i].predicted)) magPred++
      if (cells[i].stack.includes('cyan')) cyanCells++
      meanDe += cells[i].error
      meanA += rgbToLab(cells[i].predicted)[1]
    }
    const row = {
      L,
      magPred,
      magPct: +((100 * magPred) / cells.length).toFixed(2),
      cyanCells,
      cyanPct: +((100 * cyanCells) / cells.length).toFixed(2),
      meanDe: +(meanDe / cells.length).toFixed(2),
      meanA: +(meanA / cells.length).toFixed(2),
    }
    console.log('skin field', row)
    log('skin field after fix', row)
  }
}

console.log('\nDone')
