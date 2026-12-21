import { useEffect, useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { FilamentColorEditor } from '@/components/FilamentColorEditor'
import {
  DEFAULT_FILAMENTS,
  type FilamentId,
  type FilamentProfile,
} from '@/lib/color/filaments'
import { isDesktopApp } from '@/lib/settings'

type Step = 'edit' | 'name'

interface ProfileCreateDialogProps {
  open: boolean
  onDismiss: () => void
  onComplete: (args: {
    name: string
    filaments: Record<FilamentId, FilamentProfile>
  }) => void
}

function cloneDefaults(): Record<FilamentId, FilamentProfile> {
  return structuredClone(DEFAULT_FILAMENTS)
}

export function ProfileCreateDialog({
  open,
  onDismiss,
  onComplete,
}: ProfileCreateDialogProps) {
  const titleId = useId()
  const [step, setStep] = useState<Step>('edit')
  const [draft, setDraft] = useState(cloneDefaults)
  const [editingId, setEditingId] = useState<FilamentId>('cyan')
  const [name, setName] = useState('')
  const nameRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!open) return
    setStep('edit')
    setDraft(cloneDefaults())
    setEditingId('cyan')
    setName('')
  }, [open])

  useEffect(() => {
    if (open && step === 'name') {
      nameRef.current?.focus()
      nameRef.current?.select()
    }
  }, [open, step])

  if (!open) return null

  const requestClose = () => {
    const ok = window.confirm(
      'Leave without saving?\n\nThis new profile will be discarded.',
    )
    if (ok) onDismiss()
  }

  const updateDraft = (id: FilamentId, patch: Partial<FilamentProfile>) => {
    setDraft((prev) => ({
      ...prev,
      [id]: { ...prev[id], ...patch },
    }))
  }

  const acceptName = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    onComplete({ name: trimmed, filaments: structuredClone(draft) })
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[min(92dvh,780px)] w-full max-w-md flex-col overflow-hidden rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-slate-line)] px-4 py-3">
          <div>
            <h2
              id={titleId}
              className="font-display text-lg font-bold text-white"
            >
              {step === 'edit' ? 'Create new profile' : 'Name this profile'}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-fog)]">
              {step === 'edit'
                ? 'Match your filament colors, then continue'
                : isDesktopApp()
                  ? 'Saved locally and restored on next launch'
                  : 'Saved in this browser and restored on your next visit'}
            </p>
          </div>
          <button
            type="button"
            className="rounded-md p-1.5 text-[var(--color-fog)] hover:bg-[var(--color-slate-raised)] hover:text-[var(--color-mist)]"
            aria-label="Close"
            onClick={requestClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {step === 'edit' ? (
            <>
              <p className="mb-3 text-sm leading-relaxed text-[var(--color-mist)]">
                Set each filament’s RGB and transmission to match the spools
                you print with as closely as you can. Next you’ll print the
                example color wheel, then use Recalibration to fine-tune from
                the printed result.
              </p>
              <FilamentColorEditor
                idPrefix="create"
                filaments={draft}
                editingId={editingId}
                onEditingIdChange={setEditingId}
                onUpdate={updateDraft}
              />
            </>
          ) : (
            <div>
              <Label htmlFor="new-profile-name">Profile name</Label>
              <input
                ref={nameRef}
                id="new-profile-name"
                className="mt-1 flex h-10 w-full rounded-md border border-[var(--color-slate-line)] bg-[var(--color-ink)] px-3 text-sm text-[var(--color-mist)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-signal)]"
                placeholder="e.g. Bambu matte CMYBW"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') acceptName()
                }}
              />
              <p className="mt-2 text-xs text-[var(--color-fog)]">
                Use a name you’ll recognize later (printer, filament brand, or
                version). The calibration wheel will load and calculate after you save.
              </p>
            </div>
          )}
        </div>

        <div className="flex gap-2 border-t border-[var(--color-slate-line)] px-4 py-3">
          {step === 'edit' ? (
            <>
              <Button
                variant="secondary"
                className="flex-1"
                onClick={requestClose}
              >
                Cancel
              </Button>
              <Button className="flex-1" onClick={() => setStep('name')}>
                Continue
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => setStep('edit')}
              >
                Back
              </Button>
              <Button
                className="flex-1"
                disabled={!name.trim()}
                onClick={acceptName}
              >
                Save profile
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
