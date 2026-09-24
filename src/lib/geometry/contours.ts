/**
 * Contour extraction + polygon extrusion for solid filament regions.
 * Boundary edges of solid cells → linked loops → Douglas–Peucker simplify →
 * ear-clip tris → prism. Softens stair-step pixel edges into cleaner outlines.
 */

export interface Vec2 {
  x: number
  y: number
}

function pointKey(p: Vec2): string {
  return `${p.x.toFixed(4)},${p.y.toFixed(4)}`
}

/**
 * Extract closed contours from a row-major boolean mask (true = solid).
 * Coordinates are in mm with origin at the corner of cell (0,0).
 */
export function extractContours(
  mask: Uint8Array,
  width: number,
  height: number,
  cellMm: number,
): Vec2[][] {
  type Seg = { a: Vec2; b: Vec2 }
  const segs: Seg[] = []

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue
      const x0 = x * cellMm
      const y0 = y * cellMm
      const x1 = x0 + cellMm
      const y1 = y0 + cellMm
      if (y === 0 || !mask[(y - 1) * width + x]) {
        segs.push({ a: { x: x0, y: y0 }, b: { x: x1, y: y0 } })
      }
      if (x + 1 >= width || !mask[y * width + (x + 1)]) {
        segs.push({ a: { x: x1, y: y0 }, b: { x: x1, y: y1 } })
      }
      if (y + 1 >= height || !mask[(y + 1) * width + x]) {
        segs.push({ a: { x: x1, y: y1 }, b: { x: x0, y: y1 } })
      }
      if (x === 0 || !mask[y * width + (x - 1)]) {
        segs.push({ a: { x: x0, y: y1 }, b: { x: x0, y: y0 } })
      }
    }
  }

  const adj = new Map<string, Vec2[]>()
  const add = (p: Vec2, q: Vec2) => {
    const k = pointKey(p)
    const list = adj.get(k) ?? []
    list.push(q)
    adj.set(k, list)
  }
  for (const s of segs) {
    add(s.a, s.b)
    add(s.b, s.a)
  }

  const used = new Set<string>()
  const edgeId = (a: Vec2, b: Vec2) => {
    const ka = pointKey(a)
    const kb = pointKey(b)
    return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`
  }

  const loops: Vec2[][] = []
  for (const s of segs) {
    const eid = edgeId(s.a, s.b)
    if (used.has(eid)) continue
    const loop: Vec2[] = [{ ...s.a }]
    let prev = s.a
    let cur = s.b
    used.add(eid)
    loop.push({ ...cur })
    let guard = 0
    while (pointKey(cur) !== pointKey(s.a) && guard++ < segs.length + 4) {
      const nbrs = adj.get(pointKey(cur)) ?? []
      let next: Vec2 | null = null
      for (const n of nbrs) {
        if (pointKey(n) === pointKey(prev)) continue
        const id = edgeId(cur, n)
        if (used.has(id)) continue
        next = n
        used.add(id)
        break
      }
      if (!next) break
      prev = cur
      cur = next
      if (pointKey(cur) === pointKey(s.a)) break
      loop.push({ ...cur })
    }
    if (loop.length >= 3) loops.push(loop)
  }

  // Collapse collinear stair-steps, then Chaikin-smooth corners into curves.
  return loops.map((loop) =>
    smoothClosedContour(simplifyClosed(loop, cellMm * 0.55), cellMm),
  )
}

/**
 * Round raster stair-steps into smoother outlines: Chaikin corner-cutting,
 * then a light re-simplify so meshes stay printable.
 */
export function smoothClosedContour(ring: Vec2[], cellMm: number): Vec2[] {
  if (ring.length < 3) return ring
  let pts = ring.slice()
  if (pointKey(pts[0]) === pointKey(pts[pts.length - 1])) pts.pop()
  if (pts.length < 3) return ring

  // 3 Chaikin iterations ≈ cubic B-spline smoothing of the polyline.
  for (let iter = 0; iter < 3; iter++) {
    pts = chaikinClosed(pts)
  }
  // Soften remaining kinks without collapsing the shape.
  pts = laplacianSmoothClosed(pts, 2, 0.35)

  const simplified = simplifyClosed(pts, cellMm * 0.22)
  return simplified.length >= 3 ? simplified : pts
}

/** Chaikin corner cutting on a closed ring (no duplicate closing vertex). */
export function chaikinClosed(ring: Vec2[]): Vec2[] {
  const n = ring.length
  if (n < 3) return ring
  const out: Vec2[] = []
  for (let i = 0; i < n; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % n]
    out.push(
      { x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y },
      { x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y },
    )
  }
  return out
}

function laplacianSmoothClosed(
  ring: Vec2[],
  passes: number,
  lambda: number,
): Vec2[] {
  let pts = ring.map((p) => ({ ...p }))
  const n = pts.length
  for (let pass = 0; pass < passes; pass++) {
    const next: Vec2[] = new Array(n)
    for (let i = 0; i < n; i++) {
      const prev = pts[(i + n - 1) % n]
      const cur = pts[i]
      const nxt = pts[(i + 1) % n]
      const mx = (prev.x + nxt.x) * 0.5
      const my = (prev.y + nxt.y) * 0.5
      next[i] = {
        x: cur.x + lambda * (mx - cur.x),
        y: cur.y + lambda * (my - cur.y),
      }
    }
    pts = next
  }
  return pts
}

/** Douglas–Peucker for closed rings. */
export function simplifyClosed(ring: Vec2[], epsilon: number): Vec2[] {
  if (ring.length <= 4 || epsilon <= 0) return ring
  const open = ring.slice()
  if (
    open.length > 1 &&
    pointKey(open[0]) === pointKey(open[open.length - 1])
  ) {
    open.pop()
  }
  const simplified = douglasPeucker(open, epsilon)
  return simplified.length >= 3 ? simplified : ring
}

function douglasPeucker(points: Vec2[], epsilon: number): Vec2[] {
  if (points.length < 3) return points
  let maxDist = 0
  let idx = 0
  const first = points[0]
  const last = points[points.length - 1]
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpDist(points[i], first, last)
    if (d > maxDist) {
      maxDist = d
      idx = i
    }
  }
  if (maxDist > epsilon) {
    const left = douglasPeucker(points.slice(0, idx + 1), epsilon)
    const right = douglasPeucker(points.slice(idx), epsilon)
    return left.slice(0, -1).concat(right)
  }
  return [first, last]
}

function perpDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  if (len2 < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y)
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2),
  )
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** Ear-clip triangulation of a simple polygon. */
export function triangulate(ring: Vec2[]): number[] {
  const n = ring.length
  if (n < 3) return []
  const idxs: number[] = []
  for (let i = 0; i < n; i++) idxs.push(i)
  if (signedArea(ring) < 0) idxs.reverse()

  const tris: number[] = []
  let guard = 0
  while (idxs.length > 3 && guard++ < n * n) {
    let clipped = false
    for (let i = 0; i < idxs.length; i++) {
      const i0 = idxs[(i + idxs.length - 1) % idxs.length]
      const i1 = idxs[i]
      const i2 = idxs[(i + 1) % idxs.length]
      const a = ring[i0]
      const b = ring[i1]
      const c = ring[i2]
      if (!isConvex(a, b, c)) continue
      let ear = true
      for (let j = 0; j < idxs.length; j++) {
        const ik = idxs[j]
        if (ik === i0 || ik === i1 || ik === i2) continue
        if (pointInTri(ring[ik], a, b, c)) {
          ear = false
          break
        }
      }
      if (!ear) continue
      tris.push(i0, i1, i2)
      idxs.splice(i, 1)
      clipped = true
      break
    }
    if (!clipped) break
  }
  if (idxs.length === 3) tris.push(idxs[0], idxs[1], idxs[2])
  return tris
}

function signedArea(ring: Vec2[]): number {
  let a = 0
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]
    const q = ring[(i + 1) % ring.length]
    a += p.x * q.y - q.x * p.y
  }
  return a * 0.5
}

function isConvex(a: Vec2, b: Vec2, c: Vec2): boolean {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 1e-9
}

function pointInTri(p: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean {
  const area = (x1: Vec2, y1: Vec2, z1: Vec2) =>
    (y1.x - x1.x) * (z1.y - x1.y) - (y1.y - x1.y) * (z1.x - x1.x)
  const a0 = area(a, b, c)
  const a1 = area(p, b, c)
  const a2 = area(a, p, c)
  const a3 = area(a, b, p)
  const hasNeg = a1 < 0 || a2 < 0 || a3 < 0
  const hasPos = a1 > 0 || a2 > 0 || a3 > 0
  if (hasNeg && hasPos) return false
  return Math.abs(a1) + Math.abs(a2) + Math.abs(a3) <= Math.abs(a0) + 1e-6
}

/** Extrude closed rings into a prism between z0 and z1. */
export function extrudeContours(
  loops: Vec2[][],
  z0: number,
  z1: number,
  positions: number[],
  indices: number[],
) {
  for (const ring of loops) {
    if (ring.length < 3) continue
    const tris = triangulate(ring)
    if (tris.length < 3) continue

    const base = positions.length / 3
    const n = ring.length
    for (const p of ring) positions.push(p.x, p.y, z0)
    for (const p of ring) positions.push(p.x, p.y, z1)

    for (let i = 0; i < tris.length; i += 3) {
      indices.push(base + tris[i], base + tris[i + 2], base + tris[i + 1])
    }
    for (let i = 0; i < tris.length; i += 3) {
      indices.push(
        base + n + tris[i],
        base + n + tris[i + 1],
        base + n + tris[i + 2],
      )
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const b0 = base + i
      const b1 = base + j
      const t0 = base + n + i
      const t1 = base + n + j
      indices.push(b0, b1, t1, b0, t1, t0)
    }
  }
}

export function buildMask(
  count: number,
  pred: (i: number) => boolean,
): Uint8Array {
  const m = new Uint8Array(count)
  for (let i = 0; i < count; i++) m[i] = pred(i) ? 1 : 0
  return m
}
