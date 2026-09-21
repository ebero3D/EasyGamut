import * as React from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export interface LiveNumberInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'value' | 'onChange' | 'type'
  > {
  value: number
  onValueChange: (value: number) => void
  min?: number
  max?: number
  step?: number
  decimals?: number | null
}

function clampRound(
  n: number,
  min?: number,
  max?: number,
  decimals?: number | null,
): number {
  let v = n
  if (min != null) v = Math.max(min, v)
  if (max != null) v = Math.min(max, v)
  if (decimals != null) {
    const f = 10 ** decimals
    v = Math.round(v * f) / f
  }
  return v
}

/**
 * Number field that updates on every keystroke / spinner tick (for live previews).
 */
export function LiveNumberInput({
  value,
  onValueChange,
  min,
  max,
  step,
  decimals = null,
  className,
  ...props
}: LiveNumberInputProps) {
  const [text, setText] = React.useState(() =>
    decimals == null ? String(value) : Number(value.toFixed(decimals)).toString(),
  )
  const focused = React.useRef(false)

  React.useEffect(() => {
    if (!focused.current) {
      setText(
        decimals == null
          ? String(value)
          : Number(value.toFixed(decimals)).toString(),
      )
    }
  }, [value, decimals])

  const push = (raw: string) => {
    setText(raw)
    if (raw.trim() === '' || raw === '-' || raw === '.' || raw === '-.') return
    const n = Number(raw)
    if (!Number.isFinite(n)) return
    onValueChange(clampRound(n, min, max, decimals))
  }

  return (
    <Input
      {...props}
      type="number"
      inputMode="decimal"
      step={step}
      min={min}
      max={max}
      className={cn(className)}
      value={text}
      onFocus={(e) => {
        focused.current = true
        props.onFocus?.(e)
      }}
      onChange={(e) => push(e.target.value)}
      onBlur={(e) => {
        focused.current = false
        const n = Number(text)
        const next = Number.isFinite(n)
          ? clampRound(n, min, max, decimals)
          : value
        setText(
          decimals == null
            ? String(next)
            : Number(next.toFixed(decimals)).toString(),
        )
        if (next !== value) onValueChange(next)
        props.onBlur?.(e)
      }}
    />
  )
}
