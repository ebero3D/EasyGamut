import type { FilamentId } from '../color/filaments'
import type { CellSolveResult } from '../color/stackSolver'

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
  whiteBackingLayers: number
  totalThicknessMm: number
  borderWidthMm: number
  borderRadiusMm: number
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

/** Run-length merge cells along X for a fixed y,z,filament */
function flushRuns(
  positions: number[],
  indices: number[],
  y: number,
  z0: number,
  z1: number,
  cellMm: number,
  runStart: number,
  runEnd: number,
) {
  if (runEnd <= runStart) return
  appendBox(
    positions,
    indices,
    runStart * cellMm,
    y * cellMm,
    z0,
    runEnd * cellMm,
    (y + 1) * cellMm,
    z1,
  )
}

function roundedBorderMask(
  width: number,
  height: number,
  cellMm: number,
  borderWidthMm: number,
  borderRadiusMm: number,
): boolean[] {
  const mask = new Array(width * height).fill(false)
  const bw = borderWidthMm
  const br = Math.max(0, borderRadiusMm)
  const totalW = width * cellMm
  const totalH = height * cellMm

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cx = (x + 0.5) * cellMm
      const cy = (y + 0.5) * cellMm
      const distLeft = cx
      const distRight = totalW - cx
      const distBottom = cy
      const distTop = totalH - cy
      const distEdge = Math.min(distLeft, distRight, distBottom, distTop)

      // Outside rounded rect inset by radius — treat corners
      let inBorder = distEdge < bw

      if (br > 0) {
        // Corner centers of inner curve
        const nearLeft = cx < br
        const nearRight = cx > totalW - br
        const nearBottom = cy < br
        const nearTop = cy > totalH - br
        if ((nearLeft || nearRight) && (nearBottom || nearTop)) {
          const ox = nearLeft ? br : totalW - br
          const oy = nearBottom ? br : totalH - br
          const d = Math.hypot(cx - ox, cy - oy)
          // Outside the rounded corner arc but within outer bounds → border
          // Inside the panel: d < br - bw is content; br - bw <= d < br is border if we're in corner zone
          if (d > br - bw && d <= br + cellMm * 0.5) {
            inBorder = true
          } else if (d > br) {
            inBorder = true // outside round = still part of panel corner fill as border
          } else if (d < br - bw) {
            inBorder = false
          }
        }
      }

      mask[y * width + x] = inBorder
    }
  }
  return mask
}

export function buildSheetMeshes(input: SheetBuildInput): TriMesh[] {
  const {
    width,
    height,
    cellMm,
    cells,
    mixLayers,
    whiteBackingLayers,
    totalThicknessMm,
    borderWidthMm,
    borderRadiusMm,
  } = input

  const totalLayers = mixLayers + whiteBackingLayers
  const layerH = totalThicknessMm / totalLayers

  const buckets: Record<FilamentId, { positions: number[]; indices: number[] }> = {
    cyan: { positions: [], indices: [] },
    magenta: { positions: [], indices: [] },
    yellow: { positions: [], indices: [] },
    black: { positions: [], indices: [] },
    white: { positions: [], indices: [] },
  }

  const border = roundedBorderMask(
    width,
    height,
    cellMm,
    borderWidthMm,
    borderRadiusMm,
  )

  // Mix layers + white backing
  for (let z = 0; z < totalLayers; z++) {
    const z0 = z * layerH
    const z1 = (z + 1) * layerH
    const isBacking = z >= mixLayers

    for (let y = 0; y < height; y++) {
      let runFilament: FilamentId | null = null
      let runStart = 0

      for (let x = 0; x <= width; x++) {
        let fil: FilamentId | null = null
        if (x < width) {
          const idx = y * width + x
          if (border[idx]) {
            fil = 'black'
          } else if (isBacking) {
            fil = 'white'
          } else {
            fil = cells[idx].stack[z]
          }
        }

        if (fil !== runFilament) {
          if (runFilament) {
            flushRuns(
              buckets[runFilament].positions,
              buckets[runFilament].indices,
              y,
              z0,
              z1,
              cellMm,
              runStart,
              x,
            )
          }
          runFilament = fil
          runStart = x
        }
      }
    }
  }

  const nameMap: Record<FilamentId, string> = {
    cyan: 'Cyan',
    magenta: 'Magenta',
    yellow: 'Yellow',
    black: 'Black',
    white: 'White',
  }

  const meshes: TriMesh[] = []
  for (const id of Object.keys(buckets) as FilamentId[]) {
    const b = buckets[id]
    if (b.positions.length === 0) continue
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
    description: 'Solid multicolor panel with white backing and black border.',
  },
  {
    id: 'needlepoint',
    label: 'Needlepoint infill (soon)',
    description: 'Rectangular open infill for stitching — coming later.',
  },
]
