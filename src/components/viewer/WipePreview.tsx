import { useEffect, useRef } from 'react'
import type { Rgb } from '@/lib/color/filaments'
import { gridToImageData, type ImageGrid } from '@/lib/image/loadImage'

interface WipePreviewProps {
  grid: ImageGrid | null
  predicted: Rgb[] | null
  wipe: number
  className?: string
}

export function WipePreview({
  grid,
  predicted,
  wipe,
  className,
}: WipePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !grid || !predicted) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    canvas.width = grid.width
    canvas.height = grid.height

    const source = gridToImageData(grid, grid.pixels)
    const pred = gridToImageData(grid, predicted)

    ctx.putImageData(source, 0, 0)
    const split = Math.round(grid.width * wipe)
    if (split > 0 && split < grid.width) {
      ctx.putImageData(pred, 0, 0, 0, 0, split, grid.height)
      ctx.fillStyle = 'rgba(30,200,195,0.9)'
      ctx.fillRect(split - 1, 0, 2, grid.height)
    } else if (wipe >= 1) {
      ctx.putImageData(pred, 0, 0)
    }
  }, [grid, predicted, wipe])

  if (!grid) {
    return (
      <div
        className={`flex items-center justify-center text-sm text-[var(--color-fog)] ${className ?? ''}`}
      >
        Upload a photo to preview color mixing
      </div>
    )
  }

  return (
    <canvas
      ref={canvasRef}
      className={`image-pixelated h-full w-full object-contain ${className ?? ''}`}
      style={{ imageRendering: 'pixelated' }}
    />
  )
}
