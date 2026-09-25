/**
 * Bitmap mask → SVG-style path rings → hole-aware triangulation (earcut) → prism.
 * This is the vector path the slicer mesh should follow, not per-cell boxes.
 */
import earcut from 'earcut'

export interface Vec2 {
  x: number
  y: number
}

export interface PathRing {
  points: Vec2[]
  /** Signed area (CCW positive with Y-up). */
  area: number
}

export interface PathPolygon {
  outer: Vec2[]
  holes: Vec2[][]
}

function pointKey(p: Vec2): string {
  return `${p.x.toFixed(4)},${p.y.toFixed(4)}`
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

function centroid(ring: Vec2[]): Vec2 {
  let x = 0
  let y = 0
  for (const p of ring) {
    x += p.x
    y += p.y
  }
  const n = Math.max(1, ring.length)
  return { x: x / n, y: y / n }
}

function pointInRing(p: Vec2, ring: Vec2[]): boolean {
  // Ray cast
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x
    const yi = ring[i].y
    const xj = ring[j].x
    const yj = ring[j].y
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-15) + xi
    if (intersect) inside = !inside
  }
  return inside
}

function ensureWinding(ring: Vec2[], wantCcw: boolean): Vec2[] {
  const a = signedArea(ring)
  const isCcw = a > 0
  if (wantCcw === isCcw) return ring
  return ring.slice().reverse()
}

function openRing(ring: Vec2[]): Vec2[] {
  if (
    ring.length > 1 &&
    pointKey(ring[0]) === pointKey(ring[ring.length - 1])
  ) {
    return ring.slice(0, -1)
  }
  return ring
}

/** Boundary edges of solid cells → linked closed loops (stair-step). */
export function extractRawLoops(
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
    if (loop.length >= 3) loops.push(openRing(loop))
  }
  return loops
}

export function simplifyClosed(ring: Vec2[], epsilon: number): Vec2[] {
  if (ring.length <= 4 || epsilon <= 0) return ring
  const open = openRing(ring)
  if (open.length < 3) return ring
  const simplified = douglasPeucker(open, epsilon)
  return simplified.length >= 3 ? simplified : open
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

export function chaikinClosed(ring: Vec2[]): Vec2[] {
  return chaikinClosedPreserve(ring, new Array(openRing(ring).length).fill(false))
}

/**
 * Chaikin subdivision that keeps marked feature corners fixed so rectangles
 * and other intentional sharp angles do not round into curves.
 */
export function chaikinClosedPreserve(
  ring: Vec2[],
  isCorner: boolean[],
): Vec2[] {
  const pts = openRing(ring)
  const n = pts.length
  if (n < 3) return pts
  const flags =
    isCorner.length === n ? isCorner : new Array(n).fill(false)
  const out: Vec2[] = []
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const a = pts[i]
    const b = pts[j]
    const ca = flags[i]
    const cb = flags[j]
    if (ca) out.push({ ...a })
    if (!ca && !cb) {
      out.push(
        { x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y },
        { x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y },
      )
    } else if (ca && !cb) {
      out.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y })
    } else if (!ca && cb) {
      out.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y })
    }
    // both corners: leave the straight edge (a already emitted; b on next iter)
  }
  return out
}

function laplacianSmoothClosed(
  ring: Vec2[],
  passes: number,
  lambda: number,
  pinned?: boolean[],
): Vec2[] {
  let pts = openRing(ring).map((p) => ({ ...p }))
  const n = pts.length
  const pin = pinned && pinned.length === n ? pinned : null
  for (let pass = 0; pass < passes; pass++) {
    const next: Vec2[] = new Array(n)
    for (let i = 0; i < n; i++) {
      if (pin?.[i]) {
        next[i] = { ...pts[i] }
        continue
      }
      const prev = pts[(i + n - 1) % n]
      const cur = pts[i]
      const nxt = pts[(i + 1) % n]
      next[i] = {
        x: cur.x + lambda * ((prev.x + nxt.x) * 0.5 - cur.x),
        y: cur.y + lambda * ((prev.y + nxt.y) * 0.5 - cur.y),
      }
    }
    pts = next
  }
  return pts
}

/**
 * True geometric corners: sharp turn + both adjacent edges longer than a
 * stair step. Micro 90° stair corners are NOT preserved (those should smooth).
 */
export function detectFeatureCorners(
  ring: Vec2[],
  cellMm: number,
): boolean[] {
  const pts = openRing(ring)
  const n = pts.length
  const flags = new Array(n).fill(false)
  if (n < 3) return flags
  const minEdge = cellMm * 1.35
  // Turn more than ~40° (cos 40° ≈ 0.766) counts as sharp.
  const maxDot = 0.766
  for (let i = 0; i < n; i++) {
    const prev = pts[(i + n - 1) % n]
    const cur = pts[i]
    const next = pts[(i + 1) % n]
    const dx1 = cur.x - prev.x
    const dy1 = cur.y - prev.y
    const dx2 = next.x - cur.x
    const dy2 = next.y - cur.y
    const len1 = Math.hypot(dx1, dy1)
    const len2 = Math.hypot(dx2, dy2)
    if (len1 < minEdge || len2 < minEdge) continue
    const dot = (dx1 * dx2 + dy1 * dy2) / (len1 * len2)
    if (dot < maxDot) flags[i] = true
  }
  return flags
}

/** Douglas–Peucker that never drops marked corner indices. */
export function simplifyClosedPreserve(
  ring: Vec2[],
  epsilon: number,
  isCorner: boolean[],
): Vec2[] {
  const open = openRing(ring)
  if (open.length <= 4 || epsilon <= 0) return open
  if (isCorner.length !== open.length) {
    return simplifyClosed(open, epsilon)
  }
  // Split into chains between consecutive feature corners; simplify each.
  const cornerIdx: number[] = []
  for (let i = 0; i < open.length; i++) if (isCorner[i]) cornerIdx.push(i)
  if (cornerIdx.length < 2) return simplifyClosed(open, epsilon)

  const out: Vec2[] = []
  for (let c = 0; c < cornerIdx.length; c++) {
    const start = cornerIdx[c]
    const end = cornerIdx[(c + 1) % cornerIdx.length]
    const chain: Vec2[] = [{ ...open[start] }]
    if (start < end) {
      for (let i = start + 1; i <= end; i++) chain.push(open[i])
    } else {
      for (let i = start + 1; i < open.length; i++) chain.push(open[i])
      for (let i = 0; i <= end; i++) chain.push(open[i])
    }
    const simplified = douglasPeucker(chain, epsilon)
    // omit last point — it is the next corner, emitted at start of next chain
    for (let i = 0; i < simplified.length - 1; i++) out.push(simplified[i])
  }
  return out.length >= 3 ? out : open
}

/** Collapse stairs, then Chaikin-smooth into curved SVG-like outlines.
 * `smoothFactor`: 0 = keep near-stair edges, 1 = default, up to 3 = heavy.
 * True sharp corners (long adjacent edges) stay pinned so rectangles do not
 * round into soft ovals.
 */
export function smoothClosedContour(
  ring: Vec2[],
  cellMm: number,
  smoothFactor: number = 1,
): Vec2[] {
  let pts = openRing(ring)
  if (pts.length < 3) return pts

  const f = Math.max(0, Math.min(3, smoothFactor))
  if (f <= 0.001) {
    const kept = simplifyClosed(pts, cellMm * 0.25)
    return kept.length >= 3 ? kept : pts
  }

  const preEps = cellMm * (0.25 + 0.2 * f)
  const postEps = cellMm * (0.06 + 0.12 * f)
  const chaikinPasses = Math.max(1, Math.round(f * 3))
  const lapPasses = Math.max(0, Math.round(f * 2))
  const lapLambda = Math.min(0.55, 0.18 + 0.14 * f)

  // Pre-simplify lightly, then pin real corners before Chaikin.
  pts = simplifyClosed(pts, preEps)
  let corners = detectFeatureCorners(pts, cellMm)

  for (let i = 0; i < chaikinPasses; i++) {
    pts = chaikinClosedPreserve(pts, corners)
    // Re-detect: new midpoints are never corners; old corners stay near same spots.
    corners = detectFeatureCorners(pts, cellMm)
  }
  if (lapPasses > 0) {
    pts = laplacianSmoothClosed(pts, lapPasses, lapLambda, corners)
  }
  pts = simplifyClosedPreserve(pts, postEps, corners)
  // Final snap: if a corner drifted slightly, re-detect and that is fine —
  // the important part is Chaikin/Laplacian did not round long-edge corners.
  return pts.length >= 3 ? pts : openRing(ring)
}

/**
 * Build SVG path polygons from a binary mask: smooth rings, nest holes.
 */
export function maskToPathPolygons(
  mask: Uint8Array,
  width: number,
  height: number,
  cellMm: number,
  smoothFactor: number = 1,
): PathPolygon[] {
  const raw = extractRawLoops(mask, width, height, cellMm)
  const rings: PathRing[] = raw
    .map((loop) => smoothClosedContour(loop, cellMm, smoothFactor))
    .filter((p) => p.length >= 3)
    .map((points) => ({ points, area: signedArea(points) }))

  // Largest |area| first so outers are claimed before nested rings.
  rings.sort((a, b) => Math.abs(b.area) - Math.abs(a.area))

  const parent = new Array<number>(rings.length).fill(-1)
  for (let i = 0; i < rings.length; i++) {
    const c = centroid(rings[i].points)
    let best = -1
    let bestArea = Infinity
    for (let j = 0; j < i; j++) {
      // only consider larger rings as possible parents
      if (Math.abs(rings[j].area) <= Math.abs(rings[i].area)) continue
      if (!pointInRing(c, rings[j].points)) continue
      const aa = Math.abs(rings[j].area)
      if (aa < bestArea) {
        bestArea = aa
        best = j
      }
    }
    parent[i] = best
  }

  const polys: PathPolygon[] = []
  const holesOf = new Map<number, number[]>()
  for (let i = 0; i < rings.length; i++) {
    const p = parent[i]
    if (p < 0) {
      polys.push({
        outer: ensureWinding(rings[i].points, true),
        holes: [],
      })
      // map ring index → poly index via side channel
      ;(holesOf as Map<number, number[]>).set(i, [])
    } else {
      const list = holesOf.get(p) ?? []
      list.push(i)
      holesOf.set(p, list)
    }
  }

  // Rebuild polys with holes attached (outers only)
  const out: PathPolygon[] = []
  for (let i = 0; i < rings.length; i++) {
    if (parent[i] >= 0) continue
    const holeIdxs = holesOf.get(i) ?? []
    // Direct children only (hole of this outer, not nested deeper)
    const holes = holeIdxs
      .filter((h) => parent[h] === i)
      .map((h) => ensureWinding(rings[h].points, false))
    out.push({
      outer: ensureWinding(rings[i].points, true),
      holes,
    })
  }
  return out
}

/** Serialize path polygons to an SVG path `d` attribute string (Y flipped). */
export function pathPolygonsToSvgD(
  polys: PathPolygon[],
  heightMm: number,
): string {
  const parts: string[] = []
  const emit = (ring: Vec2[], close: boolean) => {
    if (ring.length < 2) return
    const fy = (y: number) => heightMm - y
    parts.push(`M${ring[0].x.toFixed(3)} ${fy(ring[0].y).toFixed(3)}`)
    for (let i = 1; i < ring.length; i++) {
      parts.push(`L${ring[i].x.toFixed(3)} ${fy(ring[i].y).toFixed(3)}`)
    }
    if (close) parts.push('Z')
  }
  for (const poly of polys) {
    emit(poly.outer, true)
    for (const h of poly.holes) emit(h, true)
  }
  return parts.join(' ')
}

export function pathPolygonsToSvg(
  polys: PathPolygon[],
  widthMm: number,
  heightMm: number,
  fill = '#4a8',
): string {
  const d = pathPolygonsToSvgD(polys, heightMm)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}" height="${heightMm}" viewBox="0 0 ${widthMm} ${heightMm}"><path d="${d}" fill="${fill}" fill-rule="evenodd" stroke="#9cf" stroke-width="${Math.max(0.05, widthMm / 400)}"/></svg>`
}

/**
 * Triangulate outer+holes with earcut. Returns flat xyz-ready 2D verts and
 * triangle indices into that vertex list.
 */
export function triangulatePathPolygon(poly: PathPolygon): {
  vertices: Vec2[]
  indices: number[]
} {
  const vertices: Vec2[] = []
  const holeIndices: number[] = []
  const flat: number[] = []

  const pushRing = (ring: Vec2[]) => {
    for (const p of ring) {
      vertices.push(p)
      flat.push(p.x, p.y)
    }
  }

  pushRing(poly.outer)
  for (const hole of poly.holes) {
    holeIndices.push(vertices.length)
    pushRing(hole)
  }

  const tris = earcut(flat, holeIndices.length ? holeIndices : undefined, 2)
  return { vertices, indices: tris }
}

/** Extrude path polygons into a prism between z0 and z1. */
export function extrudePathPolygons(
  polys: PathPolygon[],
  z0: number,
  z1: number,
  positions: number[],
  indices: number[],
) {
  for (const poly of polys) {
    if (poly.outer.length < 3) continue
    const { vertices, indices: tris } = triangulatePathPolygon(poly)
    if (tris.length < 3 || vertices.length < 3) continue

    const base = positions.length / 3
    const n = vertices.length
    for (const p of vertices) positions.push(p.x, p.y, z0)
    for (const p of vertices) positions.push(p.x, p.y, z1)

    // bottom (flip), top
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

    // Side walls along every ring edge
    const rings = [poly.outer, ...poly.holes]
    let cursor = 0
    for (const ring of rings) {
      const rn = ring.length
      for (let i = 0; i < rn; i++) {
        const j = (i + 1) % rn
        const b0 = base + cursor + i
        const b1 = base + cursor + j
        const t0 = base + n + cursor + i
        const t1 = base + n + cursor + j
        indices.push(b0, b1, t1, b0, t1, t0)
      }
      cursor += rn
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

/** @deprecated Prefer maskToPathPolygons — kept for tests. */
export function extractContours(
  mask: Uint8Array,
  width: number,
  height: number,
  cellMm: number,
  smoothFactor: number = 1,
): Vec2[][] {
  return maskToPathPolygons(mask, width, height, cellMm, smoothFactor).map(
    (p) => p.outer,
  )
}

/** @deprecated Prefer extrudePathPolygons. */
export function extrudeContours(
  loops: Vec2[][],
  z0: number,
  z1: number,
  positions: number[],
  indices: number[],
) {
  extrudePathPolygons(
    loops.map((outer) => ({ outer, holes: [] })),
    z0,
    z1,
    positions,
    indices,
  )
}

/** @deprecated Prefer triangulatePathPolygon. */
export function triangulate(ring: Vec2[]): number[] {
  return triangulatePathPolygon({ outer: ring, holes: [] }).indices
}
