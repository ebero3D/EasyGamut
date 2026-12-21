import { useId } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface InstructionsDialogProps {
  open: boolean
  onDismiss: () => void
}

const FIRST_PRINT = [
  'Just start with setting up your filament profiles — any slightly translucent filament will work, even from different brands.',
  'Set up and match the colors as close as you can to what you have, then save it under your profile.',
  'Calculate for the calibration wheel with your chosen settings on the right (for a 0.4 mm nozzle, I recommend sticking with defaults).',
  'Calculate that, download the 3MF, and print that sucker out!',
]

const RECALIBRATE = [
  'Just take the print and press Recalibrate, and compare with what the software expects.',
  'Adjust the colors for each color to get where it matches as closely as you can to the actual output.',
  "Once there, you're basically done! You can print it again if you want to test the match, or you can just go straight into printing images.",
]

function Steps({ items }: { items: string[] }) {
  return (
    <ol className="space-y-2">
      {items.map((text, i) => (
        <li key={text} className="flex gap-2.5">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-signal)] text-[11px] font-bold text-[var(--color-ink)]">
            {i + 1}
          </span>
          <span className="text-sm leading-relaxed text-[var(--color-mist)]">
            {text}
          </span>
        </li>
      ))}
    </ol>
  )
}

export function InstructionsDialog({ open, onDismiss }: InstructionsDialogProps) {
  const titleId = useId()
  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDismiss()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[min(92dvh,720px)] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-slate-line)] px-4 py-3">
          <div>
            <h2 id={titleId} className="font-display text-lg font-bold text-white">
              How to use EasyGamut
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-fog)]">
              Two quick rounds and you're printing photos
            </p>
          </div>
          <button
            type="button"
            className="rounded-md p-1.5 text-[var(--color-fog)] hover:bg-[var(--color-slate-raised)] hover:text-[var(--color-mist)]"
            aria-label="Close"
            onClick={onDismiss}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-signal)]">
              First print
            </h3>
            <Steps items={FIRST_PRINT} />
          </section>
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-signal)]">
              The next step is easy!
            </h3>
            <Steps items={RECALIBRATE} />
          </section>
        </div>

        <div className="border-t border-[var(--color-slate-line)] px-4 py-3">
          <Button className="w-full" onClick={onDismiss}>
            Got it
          </Button>
        </div>
      </div>
    </div>
  )
}
