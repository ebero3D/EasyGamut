import { useId, useState } from 'react'
import { AlertTriangle, Download, Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { FilamentId } from '@/lib/color/filaments'
import {
  BAMBU_PRINTERS,
  filamentSlot,
  SLICER_OPTIONS,
  type SlicerTarget,
} from '@/lib/export/slicers'

const SLICER_STORAGE_KEY = 'easygamut.lastSlicer'
const BAMBU_PRINTER_STORAGE_KEY = 'easygamut.lastBambuPrinter'

function readStored<T extends string>(key: string, allowed: T[], fallback: T): T {
  try {
    const saved = localStorage.getItem(key)
    if (allowed.includes(saved as T)) return saved as T
  } catch {
    /* storage unavailable */
  }
  return fallback
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage unavailable */
  }
}

export interface DownloadObject {
  name: string
  filament: FilamentId
  color: string
}

export interface DownloadChoice {
  slicer: SlicerTarget
  bambuPrinter?: string
}

interface DownloadDialogProps {
  open: boolean
  exporting: boolean
  layerHeightMm: number
  objects: DownloadObject[]
  onDownload: (choice: DownloadChoice) => void
  onDismiss: () => void
}

export function DownloadDialog(props: DownloadDialogProps) {
  if (!props.open) return null
  return <DownloadDialogBody {...props} />
}

function DownloadDialogBody({
  exporting,
  layerHeightMm,
  objects,
  onDownload,
  onDismiss,
}: DownloadDialogProps) {
  const titleId = useId()
  const [slicer, setSlicer] = useState<SlicerTarget>(() =>
    readStored(
      SLICER_STORAGE_KEY,
      SLICER_OPTIONS.map((o) => o.id),
      'bambu',
    ),
  )
  const [bambuPrinter, setBambuPrinter] = useState(() =>
    readStored(
      BAMBU_PRINTER_STORAGE_KEY,
      BAMBU_PRINTERS.map((p) => p.id),
      BAMBU_PRINTERS[0].id,
    ),
  )
  const lh = `${Number(layerHeightMm.toFixed(3))} mm`
  const isGeneric = slicer === 'generic'

  const download = () => {
    writeStored(SLICER_STORAGE_KEY, slicer)
    if (slicer === 'bambu') {
      writeStored(BAMBU_PRINTER_STORAGE_KEY, bambuPrinter)
      onDownload({ slicer, bambuPrinter })
    } else {
      onDownload({ slicer })
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !exporting) onDismiss()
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
              Download 3MF
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-fog)]">
              Pick your slicer so layer height and colors are set for you
            </p>
          </div>
          <button
            type="button"
            className="rounded-md p-1.5 text-[var(--color-fog)] hover:bg-[var(--color-slate-raised)] hover:text-[var(--color-mist)]"
            aria-label="Close"
            disabled={exporting}
            onClick={onDismiss}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <fieldset className="space-y-1.5">
            <legend className="mb-1.5 text-xs font-medium text-[var(--color-mist)]">
              Slicer
            </legend>
            {SLICER_OPTIONS.map((o) => (
              <label
                key={o.id}
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 transition ${
                  slicer === o.id
                    ? 'border-[var(--color-signal)] bg-[var(--color-signal)]/10'
                    : 'border-[var(--color-slate-line)] hover:border-[var(--color-fog)]'
                }`}
              >
                <input
                  type="radio"
                  name="slicer"
                  className="mt-0.5 accent-[var(--color-signal)]"
                  checked={slicer === o.id}
                  disabled={exporting}
                  onChange={() => setSlicer(o.id)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-white">{o.label}</span>
                  <span className="block text-[11px] text-[var(--color-fog)]">
                    {o.note}
                  </span>
                  {o.id === 'bambu' && slicer === 'bambu' && (
                    <span className="mt-2 flex items-center gap-2 text-xs text-[var(--color-mist)]">
                      Printer
                      <select
                        className="h-8 flex-1 rounded-md border border-[var(--color-slate-line)] bg-[var(--color-ink)] px-2 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-signal)]"
                        value={bambuPrinter}
                        disabled={exporting}
                        onChange={(e) => setBambuPrinter(e.target.value)}
                      >
                        {BAMBU_PRINTERS.map((p) => (
                          <option key={p.id} value={p.id}>
                            Bambu Lab {p.label} (0.4 mm nozzle)
                          </option>
                        ))}
                      </select>
                    </span>
                  )}
                </span>
              </label>
            ))}
          </fieldset>

          <div className="rounded-lg border border-[var(--color-warn)]/50 bg-[var(--color-warn)]/10 px-3 py-2.5 text-xs leading-relaxed text-[var(--color-mist)]">
            <p className="mb-1.5 flex items-center gap-1.5 font-semibold text-[var(--color-warn)]">
              <AlertTriangle className="h-3.5 w-3.5" /> Before you print
            </p>
            <ul className="list-disc space-y-1 pl-4">
              <li>
                Layer height <strong>and</strong> first layer height must both
                be <strong className="text-white">{lh}</strong>.{' '}
                {isGeneric
                  ? 'Generic 3MF does not carry slicer settings — set both yourself.'
                  : 'This is set automatically when the file opens in your slicer.'}
              </li>
              <li>
                <strong className="text-white">Do not change the layer height</strong>{' '}
                (or use adaptive / variable layer height), or the colors won't
                come out right.
              </li>
              <li>
                If required, assign each color to the object with the same name
                (filament slot numbers below).
              </li>
              {(slicer === 'orca' || slicer === 'creality') && (
                <li>
                  If the slicer asks, open the file as a project and accept its
                  presets, then pick your printer.
                </li>
              )}
            </ul>
          </div>

          {objects.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-[var(--color-mist)]">
                Objects → filament slots
              </p>
              <ul className="grid grid-cols-2 gap-1 text-xs text-[var(--color-fog)]">
                {objects.map((o) => (
                  <li key={o.name} className="flex items-center gap-2">
                    <span className="w-4 text-right text-[var(--color-mist)]">
                      {filamentSlot(o.filament)}
                    </span>
                    <span
                      className="h-3 w-3 rounded-sm border border-white/20"
                      style={{ background: o.color }}
                    />
                    {o.name}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex gap-2 border-t border-[var(--color-slate-line)] px-4 py-3">
          <Button
            variant="secondary"
            className="flex-1"
            disabled={exporting}
            onClick={onDismiss}
          >
            Cancel
          </Button>
          <Button className="flex-1" disabled={exporting} onClick={download}>
            {exporting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Preparing 3MF…
              </>
            ) : (
              <>
                <Download className="h-4 w-4" /> Download
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}
