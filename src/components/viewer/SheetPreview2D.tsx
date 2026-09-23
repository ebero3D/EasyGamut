import { useEffect, useMemo, useRef } from 'react'
import type {
  BackingColor,
  FilamentId,
  FilamentProfile,
  Rgb,
} from '@/lib/color/filaments'
import { filamentDisplayColor } from '@/lib/color/filaments'
import type { CellSolveResult } from '@/lib/color/stackSolver'
import { buildSheetFrameLayout } from '@/lib/geometry/sheet'
import { type ImageGrid } from '@/lib/image/loadImage'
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
  backingLayers: number
  backingColor: BackingColor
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
  cell: CellSolveResult | undefined,
  z: number,
  mixLayers: number,
  role: 'empty' | 'border' | 'content',
  backingColor: BackingColor,
): FilamentId | null {
  if (role === 'empty') return null
  if (role === 'border') return 'black'
  if (z >= mixLayers) return backingColor
  const id = cell?.stack[z]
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

export function SheetPreview2D({
  grid,
  cells,
  predicted,
  filaments,
  mixLayers,
  backingLayers,
  backingColor,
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
  const totalLayers = mixLayers + backingLayers
  const backLabel = backingColor === 'white' ? 'White' : 'Black'

  const frame = useMemo(() => {
    if (!grid) return null
    return buildSheetFrameLayout(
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
    for (let w = 0; w < backingLayers; w++) {
      labels.push({
        title: `${backLabel} back panel ${w + 1}`,
        subtitle: 'Top backing',
      })
    }
    return labels
  }, [mixLayers, backingLayers, backLabel])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !grid || !frame) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const { outerWidth, outerHeight, pad, roles } = frame
    canvas.width = outerWidth
    canvas.height = outerHeight
    const img = ctx.createImageData(outerWidth, outerHeight)
    const data = img.data
    const expectedLen = grid.width * grid.height
    const z = Math.min(Math.max(0, layerIndex), totalLayers - 1)

    for (let oy = 0; oy < outerHeight; oy++) {
      for (let ox = 0; ox < outerWidth; ox++) {
        const oi = oy * outerWidth + ox
        const role = roles[oi]
        const px = oi * 4
        if (role === 'empty') {
          // Checker so cut corners read as “not printed”
          const c = ((ox >> 1) + (oy >> 1)) & 1 ? 28 : 18
          data[px] = c
          data[px + 1] = c
          data[px + 2] = c + 4
          data[px + 3] = 255
          continue
        }

        let rgb: Rgb
        if (role === 'border') {
          rgb = filaments.black.rgb
        } else if (mode === 'expected') {
          if (!predicted || predicted.length !== expectedLen) {
            rgb = { r: 40, g: 40, b: 48 }
          } else {
            const cx = ox - pad
            const cy = oy - pad
            rgb = predicted[cy * grid.width + cx]
          }
        } else {
          if (!cells || cells.length !== expectedLen) {
            rgb = { r: 40, g: 40, b: 48 }
          } else {
            const cx = ox - pad
            const cy = oy - pad
            const id = filamentAtLayer(
              cells[cy * grid.width + cx],
              z,
              mixLayers,
              role,
              backingColor,
            )
            rgb = id ? filaments[id].rgb : { r: 40, g: 40, b: 48 }
          }
        }
        data[px] = rgb.r
        data[px + 1] = rgb.g
        data[px + 2] = rgb.b
        data[px + 3] = 255
      }
    }
    ctx.putImageData(img, 0, 0)
  }, [
    grid,
    frame,
    cells,
    predicted,
    filaments,
    mode,
    layerIndex,
    mixLayers,
    backingColor,
    totalLayers,
  ])

  const active = layerMeta[Math.min(layerIndex, layerMeta.length - 1)]
  const layerFilamentHint = useMemo(() => {
    if (mode !== 'layers' || !cells?.length || !frame || !grid) return null
    const z = Math.min(Math.max(0, layerIndex), totalLayers - 1)
    const counts = new Map<FilamentId, number>()
    let solid = 0
    for (let i = 0; i < frame.roles.length; i++) {
      const role = frame.roles[i]
      if (role === 'empty') continue
      const ox = i % frame.outerWidth
      const oy = Math.floor(i / frame.outerWidth)
      let cell: CellSolveResult | undefined
      if (role === 'content') {
        const cx = ox - frame.pad
        const cy = oy - frame.pad
        cell = cells[cy * grid.width + cx]
      }
      const id = filamentAtLayer(cell, z, mixLayers, role, backingColor)
      if (!id) continue
      solid++
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    if (!solid) return null
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id, n]) => ({
        id,
        n,
        pct: Math.round((n / solid) * 100),
      }))
  }, [mode, cells, frame, grid, layerIndex, totalLayers, mixLayers, backingColor])

  const aspectW = frame?.outerWidth ?? grid?.width ?? 1
  const aspectH = frame?.outerHeight ?? grid?.height ?? 1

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
              : 'CMYBW mix + outward frame — back panel not shown'}
          </p>
        )}
      </div>

      <div className="relative min-h-0 flex-1 bg-[var(--color-ink)]">
        {!grid ? (
          <div className="flex h-full items-center justify-center p-8 text-center text-sm text-[var(--color-fog)]">
            Upload a photo to preview
          </div>
        ) : (
          <div className="flex h-full w-full items-center justify-center p-3">
            <div
              className="relative"
              style={
                aspectW <= aspectH
                  ? {
                      aspectRatio: `${aspectW} / ${aspectH}`,
                      height: '100%',
                      width: 'auto',
                      maxWidth: '100%',
                    }
                  : {
                      aspectRatio: `${aspectW} / ${aspectH}`,
                      width: '100%',
                      height: 'auto',
                      maxHeight: '100%',
                    }
              }
            >
              <canvas
                ref={canvasRef}
                className="block h-full w-full"
                style={{ imageRendering: 'pixelated' }}
              />
            </div>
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
