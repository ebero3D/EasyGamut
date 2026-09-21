import * as React from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export interface DeferredNumberInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'value' | 'onChange' | 'type'
  > {
  value: number
  onCommit: (value: number) => void
  min?: number
  max?: number
  step?: number
  /** Round to this many decimal places after clamp (null = no fixed decimals) */
  decimals?: number | null
}

function formatCommitted(
  n: number,
  decimals: number | null | undefined,
): string {
  if (decimals == null) {
    return String(n)
  }
  return Number(n.toFixed(decimals)).toString()
}

function parseAndClamp(
  raw: string,
  min?: number,
  max?: number,
  step?: number,
  decimals?: number | null,
  fallback = 0,
): number {
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.') {
    return fallback
  }
  let n = Number(trimmed)
  if (!Number.isFinite(n)) return fallback
  if (min != null) n = Math.max(min, n)
  if (max != null) n = Math.min(max, n)
  if (step != null && step > 0 && min != null) {
    const steps = Math.round((n - min) / step)
    n = min + steps * step
    if (max != null) n = Math.min(max, n)
    if (min != null) n = Math.max(min, n)
  }
  if (decimals != null) {
    const f = 10 ** decimals
    n = Math.round(n * f) / f
  }
  return n
}

/**
 * Number field that lets you type freely. Commits (clamp/round) on Enter or blur.
 */
export function DeferredNumberInput({
  value,
  onCommit,
  min,
  max,
  step,
  decimals = null,
  className,
  onBlur,
  onKeyDown,
  ...props
}: DeferredNumberInputProps) {
  const [text, setText] = React.useState(() =>
    formatCommitted(value, decimals),
  )
  const focused = React.useRef(false)

  React.useEffect(() => {
    if (!focused.current) {
      setText(formatCommitted(value, decimals))
    }
  }, [value, decimals])

  const commit = () => {
    const next = parseAndClamp(text, min, max, step, decimals, value)
    setText(formatCommitted(next, decimals))
    if (next !== value) onCommit(next)
  }

  return (
    <Input
      {...props}
      type="text"
      inputMode="decimal"
      className={cn(className)}
      value={text}
      onFocus={(e) => {
        focused.current = true
        props.onFocus?.(e)
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => {
        focused.current = false
        commit()
        onBlur?.(e)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur()
        }
        onKeyDown?.(e)
      }}
    />
  )
}
