import { useEffect, useMemo, useRef } from 'react'
import type { FilamentId, FilamentProfile, Rgb } from '@/lib/color/filaments'
import { filamentDisplayColor } from '@/lib/color/filaments'
import type { CellSolveResult } from '@/lib/color/stackSolver'
import { roundedBorderMask } from '@/lib/geometry/sheet'
import { gridToImageData, type ImageGrid } from '@/lib/image/loadImage'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type PreviewMode = 'expected' | 'layers'

interface SheetPreview2DProps {
  grid: ImageGrid | null
  cells: CellSolveResult[] | null
  predicted: Rgb[] | null
  filaments: Record<FilamentId, FilamentProfile>
  mixLayers: number
  whiteBackingLayers: number
  borderWidthMm: number
  borderRadiusMm: number
  mode: PreviewMode
  onModeChange: (mode: PreviewMode) => void
  layerIndex: number
  onLayerIndexChange: (index: number) => void
  /** Optional note for expected-output toolbar (e.g. calibration mode). */
  calibrationHint?: boolean
  className?: string
}

function filamentAtLayer(
  cell: CellSolveResult,
  z: number,
  mixLayers: number,
  isBorder: boolean,
): FilamentId {
  if (isBorder) return 'black'
  if (z >= mixLayers) return 'white'
  const id = cell.stack[z]
  // Stale solves can be shorter than the current mix depth — fall back safely.
  if (
    id === 'cyan' ||
    id === 'magenta' ||
    id === 'yellow' ||
    id === 'black' ||
    id === 'white'
  ) {
    return id
  }
  return 'white'
}

/**
 * Light 3×3 box blur so dithered neighboring mixes optically blend in the
 * Expected preview (print stacks stay discrete).
 */
function opticalMixPreview(
  colors: Rgb[],
  width: number,
  height: number,
): Rgb[] {
  if (colors.length !== width * height || width < 2 || height < 1) return colors
  const out: Rgb[] = new Array(colors.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0
      let g = 0
      let b = 0
      let w = 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const c = colors[ny * width + nx]
          const weight = dx === 0 && dy === 0 ? 4 : 1
          r += c.r * weight
          g += c.g * weight
          b += c.b * weight
          w += weight
        }
      }
      out[y * width + x] = {
        r: Math.round(r / w),
        g: Math.round(g / w),
        b: Math.round(b / w),
      }
    }
  }
  return out
}

export function SheetPreview2D({
  grid,
  cells,
  predicted,
  filaments,
  mixLayers,
  whiteBackingLayers,
  borderWidthMm,
  borderRadiusMm,
  mode,
  onModeChange,
  layerIndex,
  onLayerIndexChange,
  calibrationHint = false,
  className,
}: SheetPreview2DProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const totalLayers = mixLayers + whiteBackingLayers

  const border = useMemo(() => {
    if (!grid) return null
    return roundedBorderMask(
      grid.width,
      grid.height,
      grid.cellMm,
      borderWidthMm,
      borderRadiusMm,
    )
  }, [grid, borderWidthMm, borderRadiusMm])

  const layerMeta = useMemo(() => {
    const labels: { title: string; subtitle: string }[] = []
    for (let z = 0; z < mixLayers; z++) {
      labels.push({
        title: `Layer ${z + 1}`,
        subtitle:
          z === 0
            ? 'First layer (bottom / bed)'
            : `Color mix (${mixLayers} total)`,
      })
    }
    for (let w = 0; w < whiteBackingLayers; w++) {
      labels.push({
        title: `White backing ${w + 1}`,
        subtitle: 'Top backing',
      })
    }
    return labels
  }, [mixLayers, whiteBackingLayers])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !grid) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    canvas.width = grid.width
    canvas.height = grid.height
    const expectedLen = grid.width * grid.height

    if (mode === 'expected') {
      if (!predicted || predicted.length !== expectedLen) return
      const display = opticalMixPreview(
        predicted,
        grid.width,
        grid.height,
      )
      ctx.putImageData(gridToImageData(grid, display), 0, 0)
      return
    }

    if (!cells || cells.length !== expectedLen || !border) return
    const z = Math.min(Math.max(0, layerIndex), totalLayers - 1)
    const colors: Rgb[] = new Array(expectedLen)
    for (let i = 0; i < cells.length; i++) {
      const id = filamentAtLayer(cells[i], z, mixLayers, border[i])
      colors[i] = filaments[id].rgb
    }
    ctx.putImageData(gridToImageData(grid, colors), 0, 0)
  }, [
    grid,
    cells,
    predicted,
    filaments,
    mode,
    layerIndex,
    mixLayers,
    totalLayers,
    border,
  ])

  const active = layerMeta[Math.min(layerIndex, layerMeta.length - 1)]
  const layerFilamentHint = useMemo(() => {
    if (mode !== 'layers' || !cells?.length || !border) return null
    const z = Math.min(Math.max(0, layerIndex), totalLayers - 1)
    const counts = new Map<FilamentId, number>()
    for (let i = 0; i < cells.length; i++) {
      const id = filamentAtLayer(cells[i], z, mixLayers, border[i])
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id, n]) => ({ id, n, pct: Math.round((n / cells.length) * 100) }))
  }, [mode, cells, border, layerIndex, totalLayers, mixLayers])

  return (
    <div className={cn('flex h-full flex-col', className)}>
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-slate-line)] px-3 py-2">
        <Button
          size="sm"
          variant={mode === 'expected' ? 'default' : 'secondary'}
          onClick={() => onModeChange('expected')}
        >
          Expected output
        </Button>
        <Button
          size="sm"
          variant={mode === 'layers' ? 'default' : 'secondary'}
          onClick={() => onModeChange('layers')}
        >
          Layer slide
        </Button>
        {mode === 'layers' && active && (
          <div className="ml-auto text-right">
            <p className="text-sm font-medium text-white">{active.title}</p>
            <p className="text-xs text-[var(--color-fog)]">{active.subtitle}</p>
          </div>
        )}
        {mode === 'expected' && (
          <p className="ml-auto text-xs text-[var(--color-fog)]">
            {calibrationHint
              ? 'Calibration preview — stacks fixed, corrected colors live'
              : 'CMYBW mix only — white backing layers not shown'}
          </p>
        )}
      </div>

      <div className="relative min-h-0 flex-1 bg-[var(--color-ink)]">
        {!grid ? (
          <div className="flex h-full items-center justify-center p-8 text-center text-sm text-[var(--color-fog)]">
            Upload a photo to preview
          </div>
        ) : (
          <div className="flex h-full w-full items-center justify-center p-4">
            <canvas
              ref={canvasRef}
              className="max-h-full w-full object-contain"
              style={{
                imageRendering: 'pixelated',
                aspectRatio: `${grid.width} / ${grid.height}`,
              }}
            />
          </div>
        )}
      </div>

      {mode === 'layers' && (
        <div className="space-y-2 border-t border-[var(--color-slate-line)] px-3 py-3">
          <div className="flex items-center justify-between gap-3">
            <Label>Slide through layers</Label>
            <span className="text-xs text-[var(--color-fog)]">
              {layerIndex + 1} / {totalLayers}
            </span>
          </div>
          <Slider
            value={[layerIndex]}
            min={0}
            max={Math.max(0, totalLayers - 1)}
            step={1}
            onValueChange={([v]) => onLayerIndexChange(v)}
          />
          {layerFilamentHint && (
            <ul className="flex flex-wrap gap-2 pt-1">
              {layerFilamentHint.map(({ id, pct }) => (
                <li
                  key={id}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-slate-line)] bg-[var(--color-slate-raised)] px-2 py-1 text-xs text-[var(--color-mist)]"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{
                      background: filamentDisplayColor(filaments[id]),
                    }}
                  />
                  {filaments[id].name} · {pct}%
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
