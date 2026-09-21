import * as React from 'react'
import { cn } from '@/lib/utils'

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type, ...props }, ref) => (
  <input
    type={type}
    className={cn(
      'flex h-9 w-full rounded-md border border-[var(--color-slate-line)] bg-[var(--color-ink)] px-3 py-1 text-sm text-[var(--color-mist)] shadow-sm placeholder:text-[var(--color-fog)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-signal)]',
      className,
    )}
    ref={ref}
    {...props}
  />
))
Input.displayName = 'Input'
