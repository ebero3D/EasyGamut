import { useEffect, useId, useRef, useState } from 'react'
import type { Rgb } from '@/lib/color/filaments'
import {
  darkenRgb,
  desaturateRgb,
  hexToRgb,
  hsvToRgb,
  lightenRgb,
  rgbToCss,
  rgbToHex,
  rgbToHsv,
} from '@/lib/color/rgbMath'
import { Label } from '@/components/ui/label'
import { LiveNumberInput } from '@/components/ui/live-number-input'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface ColorPickerProps {
  value: Rgb
  onChange: (rgb: Rgb) => void
  idPrefix?: string
  className?: string
}

export function ColorPicker({
  value,
  onChange,
  idPrefix = 'color',
  className,
}: ColorPickerProps) {
  const hsv = rgbToHsv(value)
  const [hexText, setHexText] = useState(() => rgbToHex(value))
  const svRef = useRef<HTMLDivElement | null>(null)
  const dragging = useRef(false)
  const hueId = useId()

  useEffect(() => {
    setHexText(rgbToHex(value))
  }, [value.r, value.g, value.b])

  const setFromHsv = (h: number, s: number, v: number) => {
    onChange(hsvToRgb({ h, s, v }))
  }

  const pickSv = (clientX: number, clientY: number) => {
    const el = svRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const s = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    const v = Math.min(1, Math.max(0, 1 - (clientY - rect.top) / rect.height))
    setFromHsv(hsv.h, s, v)
  }

  const hueCss = rgbToCss(hsvToRgb({ h: hsv.h, s: 1, v: 1 }))

  return (
    <div className={cn('space-y-3', className)}>
      <div className="flex items-stretch gap-3">
        <div
          className="h-16 w-16 shrink-0 rounded-lg border border-[var(--color-slate-line)] shadow-inner"
          style={{ background: rgbToCss(value) }}
          title="Selected filament color"
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <Label htmlFor={`${idPrefix}-hex`}>Hex</Label>
          <input
            id={`${idPrefix}-hex`}
            className="flex h-9 w-full rounded-md border border-[var(--color-slate-line)] bg-[var(--color-ink)] px-3 font-mono text-sm text-[var(--color-mist)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-signal)]"
            value={hexText}
            spellCheck={false}
            onChange={(e) => {
              const next = e.target.value
              setHexText(next)
              const parsed = hexToRgb(next)
              if (parsed) onChange(parsed)
            }}
            onBlur={() => setHexText(rgbToHex(value))}
          />
          <p className="text-[10px] text-[var(--color-fog)]">
            Match a swatch or type an exact hex / RGB below.
          </p>
        </div>
      </div>

      <div
        ref={svRef}
        className="relative h-36 w-full cursor-crosshair touch-none overflow-hidden rounded-lg border border-[var(--color-slate-line)]"
        style={{
          background: `
            linear-gradient(to top, #000, transparent),
            linear-gradient(to right, #fff, ${hueCss})
          `,
        }}
        onPointerDown={(e) => {
          dragging.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          pickSv(e.clientX, e.clientY)
        }}
        onPointerMove={(e) => {
          if (!dragging.current) return
          pickSv(e.clientX, e.clientY)
        }}
        onPointerUp={() => {
          dragging.current = false
        }}
        onPointerCancel={() => {
          dragging.current = false
        }}
      >
        <span
          className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
          style={{
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
            background: rgbToCss(value),
          }}
        />
      </div>

      <div>
        <Label htmlFor={hueId}>Hue</Label>
        <input
          id={hueId}
          type="range"
          min={0}
          max={360}
          step={1}
          value={Math.round(hsv.h)}
          className="mt-1 h-2 w-full cursor-pointer appearance-none rounded-full"
          style={{
            background:
              'linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)',
          }}
          onChange={(e) => setFromHsv(Number(e.target.value), hsv.s, hsv.v)}
        />
      </div>

      <div className="grid grid-cols-3 gap-2">
        {(['r', 'g', 'b'] as const).map((ch) => (
          <div key={ch}>
            <Label>{ch.toUpperCase()}</Label>
            <LiveNumberInput
              min={0}
              max={255}
              step={1}
              decimals={0}
              value={value[ch]}
              onValueChange={(n) => onChange({ ...value, [ch]: n })}
            />
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => onChange(desaturateRgb(value))}
        >
          Desaturate
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => onChange(lightenRgb(value))}
        >
          Lighten
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => onChange(darkenRgb(value))}
        >
          Darken
        </Button>
      </div>
    </div>
  )
}
