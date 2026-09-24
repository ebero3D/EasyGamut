import { FILAMENT_IDS, type BackingColor, type FilamentId } from '../color/filaments'
import type { CellSolveResult } from '../color/stackSolver'
import { buildMask, extractContours, extrudeContours } from './contours'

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
 * Mesh the sheet from solid color regions.
 * When vectorizeEdges is true (default), each filament island is outlined and
 * extruded as a polygon prism — smoother edges than one box per pixel.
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

  // Contour-extrude each filament layer so region edges are solid outlines
  // instead of a stair-step of per-cell boxes (the main blur source).
  const layerSize = outerWidth * outerHeight
  for (let z = 0; z < totalLayers; z++) {
    const z0 = z * layerH
    const z1 = (z + 1) * layerH
    for (let fi = 0; fi < INDEX_FIL.length; fi++) {
      const fil = INDEX_FIL[fi]
      const bucket = buckets[fil]
      const mask = buildMask(layerSize, (i) => {
        return volume[z * layerSize + i] === fi
      })
      let any = false
      for (let i = 0; i < mask.length; i++) {
        if (mask[i]) {
          any = true
          break
        }
      }
      if (!any) continue
      const loops = extractContours(mask, outerWidth, outerHeight, cellMm)
      extrudeContours(loops, z0, z1, bucket.positions, bucket.indices)
    }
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
