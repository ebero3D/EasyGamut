import { Label } from '@/components/ui/label'
import { LiveNumberInput } from '@/components/ui/live-number-input'
import {
  FILAMENT_IDS,
  type FilamentId,
  type FilamentProfile,
  filamentDisplayColor,
} from '@/lib/color/filaments'

interface FilamentColorEditorProps {
  filaments: Record<FilamentId, FilamentProfile>
  editingId: FilamentId
  onEditingIdChange: (id: FilamentId) => void
  onUpdate: (id: FilamentId, patch: Partial<FilamentProfile>) => void
  /** Optional id prefix so multiple editors can coexist. */
  idPrefix?: string
}

export function FilamentColorEditor({
  filaments,
  editingId,
  onEditingIdChange,
  onUpdate,
  idPrefix = 'fil',
}: FilamentColorEditorProps) {
  const f = filaments[editingId]

  return (
    <div>
      <div className="mb-2">
        <Label htmlFor={`${idPrefix}-pick`}>Filament</Label>
        <div className="relative mt-1">
          <select
            id={`${idPrefix}-pick`}
            className="flex h-10 w-full appearance-none rounded-md border border-[var(--color-slate-line)] bg-[var(--color-ink)] px-3 pr-9 text-sm text-[var(--color-mist)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-signal)]"
            value={editingId}
            onChange={(e) => onEditingIdChange(e.target.value as FilamentId)}
          >
            {FILAMENT_IDS.map((id) => (
              <option key={id} value={id}>
                {filaments[id].name}
              </option>
            ))}
          </select>
          <span
            className="pointer-events-none absolute right-9 top-1/2 h-3 w-3 -translate-y-1/2 rounded-sm border border-white/20"
            style={{ background: filamentDisplayColor(f) }}
          />
        </div>
      </div>
      <div className="rounded-lg border border-[var(--color-slate-line)] bg-[var(--color-ink)]/40 p-3">
        <div className="grid grid-cols-3 gap-2">
          {(['r', 'g', 'b'] as const).map((ch) => (
            <div key={ch}>
              <Label>{ch.toUpperCase()}</Label>
              <LiveNumberInput
                min={0}
                max={255}
                step={1}
                decimals={0}
                value={f.rgb[ch]}
                onValueChange={(v) =>
                  onUpdate(editingId, { rgb: { ...f.rgb, [ch]: v } })
                }
              />
            </div>
          ))}
        </div>
        <div className="mt-2">
          <Label htmlFor={`${idPrefix}-tx-${editingId}`}>Transmission</Label>
          <LiveNumberInput
            id={`${idPrefix}-tx-${editingId}`}
            min={0.01}
            max={0.99}
            step={0.01}
            decimals={2}
            value={f.transmission}
            onValueChange={(v) =>
              onUpdate(editingId, { transmission: v })
            }
          />
          <p className="mt-1 text-[10px] text-[var(--color-fog)]">
            0.01 = nearly opaque · 0.99 = nearly clear
          </p>
        </div>
      </div>
    </div>
  )
}
