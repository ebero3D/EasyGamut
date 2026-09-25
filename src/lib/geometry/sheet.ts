import { FILAMENT_IDS, type BackingColor, type FilamentId } from '../color/filaments'
import type { CellSolveResult } from '../color/stackSolver'
import {
  buildMask,
  extrudePathPolygons,
  maskToPathPolygons,
} from './contours'

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface TriMesh {
  name: string
  filament: FilamentId
  /** Flat xyz triples for vertices */
  vertices: Float32Array
  /** Triangle indices */
  indices: Uint32Array
}

export interface SheetBuildInput {
  width: number
  height: number
  cellMm: number
  cells: CellSolveResult[]
  mixLayers: number
  backingLayers: number
  backingColor: BackingColor
  totalThicknessMm: number
  borderWidthMm: number
  borderRadiusMm: number
  /**
   * When true (max-colors / vectorize mode), mesh from SVG path outlines.
   * When false, use greedy voxel boxes (better for dithered pixel stacks).
   */
  vectorize?: boolean
  /** SVG outline smoothing strength (0–3). Only used when vectorize is true. */
  svgSmoothFactor?: number
}

/** Per-cell role on the expanded (image + outward frame) grid. */
export type CellRole = 'empty' | 'border' | 'content'

export interface SheetFrameLayout {
  /** Image grid size (content only). */
  contentWidth: number
  contentHeight: number
  /** Expanded outer grid including outward border pad. */
  outerWidth: number
  outerHeight: number
  /** Cells of padding on each side (ceil of borderWidth / cellMm). */
  pad: number
  cellMm: number
  borderWidthMm: number
  borderRadiusMm: number
  /** Role for each outer cell, row-major outerWidth * outerHeight. */
  roles: CellRole[]
  outerWidthMm: number
  outerHeightMm: number
}

function appendBox(
  positions: number[],
  indices: number[],
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
) {
  const base = positions.length / 3
  const corners: [number, number, number][] = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ]
  for (const c of corners) {
    positions.push(c[0], c[1], c[2])
  }
  const faces = [
    [0, 1, 2, 0, 2, 3], // bottom
    [4, 6, 5, 4, 7, 6], // top
    [0, 4, 5, 0, 5, 1], // y0
    [2, 6, 7, 2, 7, 3], // y1
    [0, 3, 7, 0, 7, 4], // x0
    [1, 5, 6, 1, 6, 2], // x1
  ]
  for (const f of faces) {
    for (const i of f) indices.push(base + i)
  }
}

/** Point-in-rounded-rect test for a filled rounded rectangle [0,w]×[0,h]. */
export function pointInRoundedRect(
  px: number,
  py: number,
  w: number,
  h: number,
  radius: number,
): boolean {
  if (px < 0 || py < 0 || px > w || py > h) return false
  const r = Math.min(Math.max(0, radius), w / 2, h / 2)
  if (r <= 0) return true
  const inX = px >= r && px <= w - r
  const inY = py >= r && py <= h - r
  if (inX || inY) return true
  const cx = px < r ? r : w - r
  const cy = py < r ? r : h - r
  return (px - cx) * (px - cx) + (py - cy) * (py - cy) <= r * r
}

/**
 * Build an expanded frame layout: border extrudes outward from the picture,
 * then outer corners are radially cut so the model silhouette is soft.
 */
export function buildSheetFrameLayout(
  contentWidth: number,
  contentHeight: number,
  cellMm: number,
  borderWidthMm: number,
  borderRadiusMm: number,
): SheetFrameLayout {
  const bw = Math.max(0, borderWidthMm)
  const pad = bw <= 0 ? 0 : Math.max(1, Math.ceil(bw / cellMm - 1e-9))
  const outerWidth = contentWidth + 2 * pad
  const outerHeight = contentHeight + 2 * pad
  const outerWidthMm = outerWidth * cellMm
  const outerHeightMm = outerHeight * cellMm
  const br = Math.max(0, borderRadiusMm)

  const roles: CellRole[] = new Array(outerWidth * outerHeight)
  for (let y = 0; y < outerHeight; y++) {
    for (let x = 0; x < outerWidth; x++) {
      const cx = (x + 0.5) * cellMm
      const cy = (y + 0.5) * cellMm
      const inOuter = pointInRoundedRect(
        cx,
        cy,
        outerWidthMm,
        outerHeightMm,
        br,
      )
      if (!inOuter) {
        roles[y * outerWidth + x] = 'empty'
        continue
      }
      const inContent =
        x >= pad &&
        x < pad + contentWidth &&
        y >= pad &&
        y < pad + contentHeight
      roles[y * outerWidth + x] = inContent ? 'content' : 'border'
    }
  }

  return {
    contentWidth,
    contentHeight,
    outerWidth,
    outerHeight,
    pad,
    cellMm,
    borderWidthMm: bw,
    borderRadiusMm: br,
    roles,
    outerWidthMm,
    outerHeightMm,
  }
}

/**
 * @deprecated Prefer buildSheetFrameLayout — kept for callers that only need
 * a content-sized boolean border mask (legacy inset behavior removed).
 * Returns true for outer-frame border cells mapped… Not used for new builds.
 *
 * Compatibility shim: returns a content-sized mask that is always false
 * (border no longer eats into the picture). Preview/mesh use the frame layout.
 */
export function roundedBorderMask(
  width: number,
  height: number,
  _cellMm: number,
  _borderWidthMm: number,
  _borderRadiusMm: number,
): boolean[] {
  return new Array(width * height).fill(false)
}

const FIL_INDEX: Record<FilamentId, number> = {
  cyan: 0,
  magenta: 1,
  yellow: 2,
  black: 3,
  white: 4,
}
const INDEX_FIL: FilamentId[] = ['cyan', 'magenta', 'yellow', 'black', 'white']
const EMPTY = 255

/**
 * Mesh the sheet for 3MF export.
 *
 * - vectorize=true: SVG-style path polygons (smoothed outlines + holes) →
 *   earcut → extruded prisms (crisp region edges).
 * - vectorize=false: greedy voxel boxes (merge runs in X/Y/Z) for dithered
 *   pixel stacks without exploding into thousands of tiny outlines.
 *
 * Frame: border extrudes outward from the photo; outer corners are rounded.
 */
export function buildSheetMeshes(input: SheetBuildInput): TriMesh[] {
  const {
    width,
    height,
    cellMm,
    cells,
    mixLayers,
    backingLayers,
    backingColor,
    totalThicknessMm,
    borderWidthMm,
    borderRadiusMm,
    vectorize = false,
    svgSmoothFactor = 1,
  } = input

  const totalLayers = mixLayers + backingLayers
  const layerH = totalThicknessMm / totalLayers
  const frame = buildSheetFrameLayout(
    width,
    height,
    cellMm,
    borderWidthMm,
    borderRadiusMm,
  )
  const { outerWidth, outerHeight, pad, roles } = frame

  const buckets: Record<FilamentId, { positions: number[]; indices: number[] }> =
    {
      cyan: { positions: [], indices: [] },
      magenta: { positions: [], indices: [] },
      yellow: { positions: [], indices: [] },
      black: { positions: [], indices: [] },
      white: { positions: [], indices: [] },
    }

  const isFilamentId = (id: unknown): id is FilamentId =>
    typeof id === 'string' && id in buckets

  const volume = new Uint8Array(outerWidth * outerHeight * totalLayers)
  volume.fill(EMPTY)

  for (let y = 0; y < outerHeight; y++) {
    for (let x = 0; x < outerWidth; x++) {
      const role = roles[y * outerWidth + x]
      if (role === 'empty') continue

      let stack: CellSolveResult['stack'] | undefined
      if (role === 'content') {
        const cx = x - pad
        const cy = y - pad
        stack = cells[cy * width + cx]?.stack
      }

      for (let z = 0; z < totalLayers; z++) {
        let fil: FilamentId
        if (role === 'border') fil = 'black'
        else if (z >= mixLayers) fil = backingColor
        else {
          const fromStack = stack?.[z]
          fil = isFilamentId(fromStack) ? fromStack : 'white'
        }
        volume[(z * outerHeight + y) * outerWidth + x] = FIL_INDEX[fil]
      }
    }
  }

  if (vectorize) {
    meshFromSvgPaths(
      volume,
      outerWidth,
      outerHeight,
      totalLayers,
      cellMm,
      layerH,
      buckets,
      svgSmoothFactor,
    )
  } else {
    meshFromGreedyBoxes(
      volume,
      outerWidth,
      outerHeight,
      totalLayers,
      cellMm,
      layerH,
      buckets,
    )
  }

  const nameMap: Record<FilamentId, string> = {
    cyan: 'Cyan',
    magenta: 'Magenta',
    yellow: 'Yellow',
    black: 'Black',
    white: 'White',
  }

  // Emit White→Black→Yellow→Magenta→Cyan so PrusaSlicer / similar assign
  // extruders in the order operators typically load those spools.
  const meshes: TriMesh[] = []
  for (const id of [...FILAMENT_IDS].reverse()) {
    const b = buckets[id]
    if (!b || b.positions.length === 0) continue
    meshes.push({
      name: nameMap[id],
      filament: id,
      vertices: new Float32Array(b.positions),
      indices: new Uint32Array(b.indices),
    })
  }
  return meshes
}

type BucketMap = Record<FilamentId, { positions: number[]; indices: number[] }>

function meshFromSvgPaths(
  volume: Uint8Array,
  outerWidth: number,
  outerHeight: number,
  totalLayers: number,
  cellMm: number,
  layerH: number,
  buckets: BucketMap,
  svgSmoothFactor: number,
) {
  const layerSize = outerWidth * outerHeight
  for (let z = 0; z < totalLayers; ) {
    let zEnd = z + 1
    growZ: while (zEnd < totalLayers) {
      for (let i = 0; i < layerSize; i++) {
        if (volume[z * layerSize + i] !== volume[zEnd * layerSize + i]) {
          break growZ
        }
      }
      zEnd++
    }

    for (let fi = 0; fi < INDEX_FIL.length; fi++) {
      const fil = INDEX_FIL[fi]
      const bucket = buckets[fil]
      const mask = buildMask(
        layerSize,
        (i) => volume[z * layerSize + i] === fi,
      )
      let any = false
      for (let i = 0; i < mask.length; i++) {
        if (mask[i]) {
          any = true
          break
        }
      }
      if (!any) continue

      const polys = maskToPathPolygons(
        mask,
        outerWidth,
        outerHeight,
        cellMm,
        svgSmoothFactor,
      )
      if (polys.length === 0) {
        for (let y = 0; y < outerHeight; y++) {
          for (let x = 0; x < outerWidth; x++) {
            if (mask[y * outerWidth + x]) {
              appendBox(
                bucket.positions,
                bucket.indices,
                x * cellMm,
                y * cellMm,
                z * layerH,
                (x + 1) * cellMm,
                (y + 1) * cellMm,
                zEnd * layerH,
              )
            }
          }
        }
        continue
      }
      extrudePathPolygons(
        polys,
        z * layerH,
        zEnd * layerH,
        bucket.positions,
        bucket.indices,
      )
    }
    z = zEnd
  }
}

function meshFromGreedyBoxes(
  volume: Uint8Array,
  outerWidth: number,
  outerHeight: number,
  totalLayers: number,
  cellMm: number,
  layerH: number,
  buckets: BucketMap,
) {
  const visited = new Uint8Array(volume.length)

  const at = (x: number, y: number, z: number) =>
    volume[(z * outerHeight + y) * outerWidth + x]
  const seen = (x: number, y: number, z: number) =>
    visited[(z * outerHeight + y) * outerWidth + x] !== 0
  const mark = (x: number, y: number, z: number) => {
    visited[(z * outerHeight + y) * outerWidth + x] = 1
  }

  for (let z = 0; z < totalLayers; z++) {
    for (let y = 0; y < outerHeight; y++) {
      for (let x = 0; x < outerWidth; x++) {
        if (seen(x, y, z)) continue
        const filIdx = at(x, y, z)
        if (filIdx === EMPTY) continue
        const fil = INDEX_FIL[filIdx]
        const bucket = buckets[fil]
        if (!bucket) continue

        let zEnd = z + 1
        while (
          zEnd < totalLayers &&
          at(x, y, zEnd) === filIdx &&
          !seen(x, y, zEnd)
        ) {
          zEnd++
        }

        let xEnd = x + 1
        growX: while (xEnd < outerWidth) {
          for (let zz = z; zz < zEnd; zz++) {
            if (at(xEnd, y, zz) !== filIdx || seen(xEnd, y, zz)) break growX
          }
          xEnd++
        }

        let yEnd = y + 1
        growY: while (yEnd < outerHeight) {
          for (let xx = x; xx < xEnd; xx++) {
            for (let zz = z; zz < zEnd; zz++) {
              if (at(xx, yEnd, zz) !== filIdx || seen(xx, yEnd, zz)) break growY
            }
          }
          yEnd++
        }

        for (let zz = z; zz < zEnd; zz++) {
          for (let yy = y; yy < yEnd; yy++) {
            for (let xx = x; xx < xEnd; xx++) {
              mark(xx, yy, zz)
            }
          }
        }

        appendBox(
          bucket.positions,
          bucket.indices,
          x * cellMm,
          y * cellMm,
          z * layerH,
          xEnd * cellMm,
          yEnd * cellMm,
          zEnd * layerH,
        )
      }
    }
  }
}

export interface TemplateInfo {
  id: string
  label: string
  description: string
}

export const TEMPLATES: TemplateInfo[] = [
  {
    id: 'thin-sheet',
    label: 'Thin sheet',
    description:
      'Solid multicolor panel with black back panel and outward black frame.',
  },
  {
    id: 'needlepoint',
    label: 'Needlepoint infill (soon)',
    description: 'Rectangular open infill for stitching — coming later.',
  },
]
