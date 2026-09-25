/**
 * Verify SVG-path meshing: circle should not be stair-boxed; donut must keep hole.
 * Logs NDJSON for debug mode.
 */
import { writeFileSync, appendFileSync } from 'node:fs'
import {
  buildMask,
  maskToPathPolygons,
  pathPolygonsToSvg,
  triangulatePathPolygon,
  extrudePathPolygons,
  extractRawLoops,
} from '../src/lib/geometry/contours.ts'

const LOG = '/workspace/.cursor/debug-acb2c3.log'
function log(hypothesisId: string, message: string, data: Record<string, unknown>) {
  appendFileSync(
    LOG,
    JSON.stringify({
      sessionId: 'acb2c3',
      hypothesisId,
      location: 'verify-svg-mesh.mts',
      message,
      data,
      timestamp: Date.now(),
    }) + '\n',
  )
}

function fillCircle(
  w: number,
  h: number,
  cx: number,
  cy: number,
  r: number,
): Uint8Array {
  return buildMask(w * h, (i) => {
    const x = i % w
    const y = Math.floor(i / w)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r ** 2
  })
}

function fillDonut(
  w: number,
  h: number,
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
): Uint8Array {
  return buildMask(w * h, (i) => {
    const x = i % w
    const y = Math.floor(i / w)
    const d2 = (x - cx) ** 2 + (y - cy) ** 2
    return d2 <= rOuter ** 2 && d2 >= rInner ** 2
  })
}

/** Fraction of consecutive edge turns that are ~90° (stair signature). */
function stairFraction(ring: { x: number; y: number }[]): number {
  if (ring.length < 4) return 0
  let stairs = 0
  let turns = 0
  for (let i = 0; i < ring.length; i++) {
    const a = ring[(i + ring.length - 1) % ring.length]
    const b = ring[i]
    const c = ring[(i + 1) % ring.length]
    const dx1 = b.x - a.x
    const dy1 = b.y - a.y
    const dx2 = c.x - b.x
    const dy2 = c.y - b.y
    const len1 = Math.hypot(dx1, dy1)
    const len2 = Math.hypot(dx2, dy2)
    if (len1 < 1e-9 || len2 < 1e-9) continue
    const cross = (dx1 * dy2 - dy1 * dx2) / (len1 * len2)
    const dot = (dx1 * dx2 + dy1 * dy2) / (len1 * len2)
    turns++
    // near-orthogonal turn
    if (Math.abs(dot) < 0.2 && Math.abs(cross) > 0.8) stairs++
  }
  return turns ? stairs / turns : 0
}

/** Longest triangle edge / region diameter — starburst proxy. */
function maxEdgeRatio(
  verts: { x: number; y: number }[],
  indices: number[],
): number {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  for (const v of verts) {
    minX = Math.min(minX, v.x)
    minY = Math.min(minY, v.y)
    maxX = Math.max(maxX, v.x)
    maxY = Math.max(maxY, v.y)
  }
  const diam = Math.hypot(maxX - minX, maxY - minY) || 1
  let maxE = 0
  for (let i = 0; i < indices.length; i += 3) {
    for (const [a, b] of [
      [indices[i], indices[i + 1]],
      [indices[i + 1], indices[i + 2]],
      [indices[i + 2], indices[i]],
    ] as const) {
      const va = verts[a]
      const vb = verts[b]
      maxE = Math.max(maxE, Math.hypot(va.x - vb.x, va.y - vb.y))
    }
  }
  return maxE / diam
}

const W = 64
const H = 64
const cell = 0.4

// --- Circle ---
const circle = fillCircle(W, H, 32, 32, 20)
const rawCircle = extractRawLoops(circle, W, H, cell)
const polysCircle = maskToPathPolygons(circle, W, H, cell)
const rawStair = stairFraction(rawCircle[0] ?? [])
const smoothStair = stairFraction(polysCircle[0]?.outer ?? [])
const triC = triangulatePathPolygon(polysCircle[0]!)
const edgeRatioC = maxEdgeRatio(triC.vertices, triC.indices)

log('H1', 'circle stair fraction raw vs smooth', {
  rawStair,
  smoothStair,
  rawVerts: rawCircle[0]?.length ?? 0,
  smoothVerts: polysCircle[0]?.outer.length ?? 0,
  tris: triC.indices.length / 3,
  edgeRatio: edgeRatioC,
})

writeFileSync(
  '/opt/cursor/artifacts/circle-vector.svg',
  pathPolygonsToSvg(polysCircle, W * cell, H * cell, '#e8a020'),
)

// --- Donut (hole) ---
const donut = fillDonut(W, H, 32, 32, 22, 10)
const polysDonut = maskToPathPolygons(donut, W, H, cell)
const holes = polysDonut.reduce((n, p) => n + p.holes.length, 0)
const triD = triangulatePathPolygon(polysDonut[0]!)
const edgeRatioD = maxEdgeRatio(triD.vertices, triD.indices)
// Sample center should be outside solid (hole) — earcut should not fill it densely
// Check: any triangle covering center?
function triContains(px: number, py: number, a: number, b: number, c: number) {
  const A = triD.vertices[a]
  const B = triD.vertices[b]
  const C = triD.vertices[c]
  const s =
    (A.y * C.x - A.x * C.y + (C.y - A.y) * px + (A.x - C.x) * py) /
    (A.y * C.x - A.x * C.y + (C.y - A.y) * B.x + (A.x - C.x) * B.y)
  const t =
    (A.x * B.y - A.y * B.x + (A.y - B.y) * px + (B.x - A.x) * py) /
    (A.y * C.x - A.x * C.y + (C.y - A.y) * B.x + (A.x - C.x) * B.y)
  return s > 0 && t > 0 && 1 - s - t > 0
}
const cx = 32 * cell
const cy = 32 * cell
let centerFilled = false
for (let i = 0; i < triD.indices.length; i += 3) {
  if (triContains(cx, cy, triD.indices[i], triD.indices[i + 1], triD.indices[i + 2])) {
    centerFilled = true
    break
  }
}

log('H2', 'donut hole nesting + no starburst', {
  polyCount: polysDonut.length,
  holes,
  tris: triD.indices.length / 3,
  edgeRatio: edgeRatioD,
  centerFilled,
  outerVerts: polysDonut[0]?.outer.length ?? 0,
  holeVerts: polysDonut[0]?.holes[0]?.length ?? 0,
})

writeFileSync(
  '/opt/cursor/artifacts/donut-vector.svg',
  pathPolygonsToSvg(polysDonut, W * cell, H * cell, '#c040a0'),
)

// Extrude smoke
const pos: number[] = []
const idx: number[] = []
extrudePathPolygons(polysDonut, 0, 0.2, pos, idx)
log('H3', 'extrude produced volume', {
  verts: pos.length / 3,
  tris: idx.length / 3,
})

const pass =
  smoothStair < rawStair * 0.55 &&
  holes >= 1 &&
  !centerFilled &&
  edgeRatioD < 1.15 &&
  edgeRatioC < 1.15 &&
  idx.length > 0

log('VERIFY', pass ? 'PASS svg mesh' : 'FAIL svg mesh', {
  pass,
  smoothStair,
  rawStair,
  holes,
  centerFilled,
  edgeRatioC,
  edgeRatioD,
})

console.log(
  JSON.stringify(
    {
      pass,
      rawStair: +rawStair.toFixed(3),
      smoothStair: +smoothStair.toFixed(3),
      holes,
      centerFilled,
      edgeRatioC: +edgeRatioC.toFixed(3),
      edgeRatioD: +edgeRatioD.toFixed(3),
      extrudeTris: idx.length / 3,
    },
    null,
    2,
  ),
)
if (!pass) process.exit(1)
