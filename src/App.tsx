import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, ImagePlus, Loader2, MoveVertical } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import {
  SheetPreview2D,
  type PreviewMode,
} from '@/components/viewer/SheetPreview2D'
import {
  FILAMENT_IDS,
  MIX_FILAMENT_IDS,
  type FilamentId,
  type FilamentProfile,
  filamentDisplayColor,
} from '@/lib/color/filaments'
import {
  type FirstLayerPolicy,
  type FirstLayerSettings,
} from '@/lib/color/firstLayer'
import type { CellSolveResult } from '@/lib/color/stackSolver'
import { downloadBlob } from '@/lib/export/threeMF'
import { buildSheetMeshes, type TriMesh } from '@/lib/geometry/sheet'
import {
  defaultWidthMm,
  heightFromWidth,
  loadImageFile,
  resampleToGrid,
  widthFromHeight,
  type ImageGrid,
} from '@/lib/image/loadImage'
import type {
  WorkerError,
  WorkerProgress,
  WorkerRequest,
  WorkerResult,
} from '@/workers/solveWorker'
import {
  clearSettings,
  DEFAULT_SETTINGS,
  LAYERS_PER_PATTERN,
  loadSettings,
  MAX_PATTERN_REPEATS,
  MIN_PATTERN_REPEATS,
  mixLayersFromRepeats,
  saveSettings,
  type AppSettings,
} from '@/lib/settings'

type Status = 'idle' | 'loading' | 'solving' | 'ready' | 'error'

function initialSettings(): AppSettings {
  if (typeof window === 'undefined') return structuredClone(DEFAULT_SETTINGS)
  return loadSettings()
}

export default function App() {
  const [filaments, setFilaments] = useState(
    () => initialSettings().filaments,
  )
  const [firstLayer, setFirstLayer] = useState(
    () => initialSettings().firstLayer,
  )
  const [pixelSizeMm, setPixelSizeMm] = useState(
    () => initialSettings().pixelSizeMm,
  )
  const [widthMm, setWidthMm] = useState(80)
  const [thicknessMm, setThicknessMm] = useState(
    () => initialSettings().thicknessMm,
  )
  const [patternRepeats, setPatternRepeats] = useState(
    () => initialSettings().patternRepeats,
  )
  const [whiteBackingLayers] = useState(
    () => initialSettings().whiteBackingLayers,
  )
  const [borderWidthMm, setBorderWidthMm] = useState(
    () => initialSettings().borderWidthMm,
  )
  const [borderRadiusMm, setBorderRadiusMm] = useState(
    () => initialSettings().borderRadiusMm,
  )
  const [scalePercent, setScalePercent] = useState(100)
  const [settingsNote, setSettingsNote] = useState<string | null>(null)
  const [editingFilament, setEditingFilament] =
    useState<FilamentId>('cyan')

  const mixLayers = mixLayersFromRepeats(patternRepeats)

  const [fileName, setFileName] = useState<string | null>(null)
  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null)
  const [grid, setGrid] = useState<ImageGrid | null>(null)
  const [cells, setCells] = useState<CellSolveResult[] | null>(null)
  const [meshes, setMeshes] = useState<TriMesh[]>([])
  const [previewMode, setPreviewMode] = useState<PreviewMode>('expected')
  const [layerIndex, setLayerIndex] = useState(0)
  const [status, setStatus] = useState<Status>('idle')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const baseWidthRef = useRef(80)
  const workerRef = useRef<Worker | null>(null)
  const solveGen = useRef(0)

  const heightMm = useMemo(() => {
    if (!sourceImg) return Math.round((widthMm * 0.75) * 100) / 100
    return heightFromWidth(
      widthMm,
      sourceImg.naturalWidth,
      sourceImg.naturalHeight,
    )
  }, [widthMm, sourceImg])

  const predicted = useMemo(
    () => (cells ? cells.map((c) => c.predicted) : null),
    [cells],
  )

  const avgError = useMemo(() => {
    if (!cells?.length) return null
    const sum = cells.reduce((a, c) => a + c.error, 0)
    return sum / cells.length
  }, [cells])

  // Resample when image or size/nozzle changes
  useEffect(() => {
    if (!sourceImg) return
    try {
      const g = resampleToGrid(sourceImg, widthMm, pixelSizeMm)
      setGrid(g)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setStatus('error')
    }
  }, [sourceImg, widthMm, pixelSizeMm])

  // Solve when grid or color settings change
  useEffect(() => {
    if (!grid) return

    if (!workerRef.current) {
      workerRef.current = new Worker(
        new URL('./workers/solveWorker.ts', import.meta.url),
        { type: 'module' },
      )
    }
    const worker = workerRef.current
    const gen = ++solveGen.current
    setStatus('solving')
    setProgress(0)

    const onMessage = (
      ev: MessageEvent<WorkerProgress | WorkerResult | WorkerError>,
    ) => {
      if (gen !== solveGen.current) return
      const msg = ev.data
      if (msg.type === 'progress') {
        setProgress(msg.done / msg.total)
      } else if (msg.type === 'result') {
        setCells(msg.cells)
        setStatus('ready')
        setProgress(1)
      } else if (msg.type === 'error') {
        setError(msg.message)
        setStatus('error')
      }
    }
    worker.addEventListener('message', onMessage)

    const req: WorkerRequest = {
      type: 'solve',
      pixels: grid.pixels,
      mixLayers,
      patternRepeats,
      whiteBackingLayers,
      firstLayer,
      filaments,
    }
    worker.postMessage(req)

    return () => {
      worker.removeEventListener('message', onMessage)
    }
  }, [grid, mixLayers, patternRepeats, whiteBackingLayers, firstLayer, filaments])

  // Build meshes when cells ready
  useEffect(() => {
    if (!grid || !cells) {
      setMeshes([])
      return
    }
    const built = buildSheetMeshes({
      width: grid.width,
      height: grid.height,
      cellMm: grid.cellMm,
      cells,
      mixLayers,
      whiteBackingLayers,
      totalThicknessMm: thicknessMm,
      borderWidthMm,
      borderRadiusMm,
    })
    setMeshes(built)
  }, [
    grid,
    cells,
    mixLayers,
    whiteBackingLayers,
    thicknessMm,
    borderWidthMm,
    borderRadiusMm,
  ])

  useEffect(() => {
    return () => {
      workerRef.current?.terminate()
    }
  }, [])

  const onUpload = useCallback(async (file: File) => {
    setStatus('loading')
    setError(null)
    setFileName(file.name)
    try {
      const img = await loadImageFile(file)
      const w = defaultWidthMm(img)
      baseWidthRef.current = w
      setWidthMm(w)
      setScalePercent(100)
      setSourceImg(img)
      setStatus('solving')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that image.')
      setStatus('error')
    }
  }, [])

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      const file = e.dataTransfer.files?.[0]
      if (file) void onUpload(file)
    },
    [onUpload],
  )

  const updateFilament = (id: FilamentId, patch: Partial<FilamentProfile>) => {
    setFilaments((prev) => ({
      ...prev,
      [id]: { ...prev[id], ...patch },
    }))
  }

  const currentSettings = useMemo(
    (): AppSettings => ({
      filaments,
      firstLayer,
      pixelSizeMm,
      thicknessMm,
      patternRepeats,
      whiteBackingLayers,
      borderWidthMm,
      borderRadiusMm,
    }),
    [
      filaments,
      firstLayer,
      pixelSizeMm,
      thicknessMm,
      patternRepeats,
      whiteBackingLayers,
      borderWidthMm,
      borderRadiusMm,
    ],
  )

  // Remember settings for the next visit
  useEffect(() => {
    const t = window.setTimeout(() => {
      saveSettings(currentSettings)
      setSettingsNote('Settings will be remembered next time you open ChromaSheet.')
    }, 400)
    return () => window.clearTimeout(t)
  }, [currentSettings])

  const onSaveSettings = () => {
    saveSettings(currentSettings)
    setSettingsNote('Settings saved.')
  }

  const onResetSettings = () => {
    const d = structuredClone(DEFAULT_SETTINGS)
    clearSettings()
    setFilaments(d.filaments)
    setFirstLayer(d.firstLayer)
    setPixelSizeMm(d.pixelSizeMm)
    setThicknessMm(d.thicknessMm)
    setPatternRepeats(d.patternRepeats)
    setBorderWidthMm(d.borderWidthMm)
    setBorderRadiusMm(d.borderRadiusMm)
    setSettingsNote('Restored defaults.')
  }

  const movePriority = (id: FilamentId, dir: -1 | 1) => {
    setFirstLayer((prev: FirstLayerSettings) => {
      const order = [...prev.priorityOrder]
      const i = order.indexOf(id)
      const j = i + dir
      if (i < 0 || j < 0 || j >= order.length) return prev
      ;[order[i], order[j]] = [order[j], order[i]]
      return { ...prev, priorityOrder: order, policy: 'fixed' }
    })
  }

  const setWidthFromPercent = (pct: number) => {
    setScalePercent(pct)
    setWidthMm(Math.round(baseWidthRef.current * (pct / 100) * 100) / 100)
  }

  const setWidthLocked = (w: number) => {
    setWidthMm(w)
    setScalePercent(Math.round((w / baseWidthRef.current) * 1000) / 10)
  }

  const setHeightLocked = (h: number) => {
    if (!sourceImg) return
    const w = widthFromHeight(h, sourceImg.naturalWidth, sourceImg.naturalHeight)
    setWidthLocked(w)
  }

  const onExport = async () => {
    if (!meshes.length) return
    setExporting(true)
    await new Promise<void>((r) => setTimeout(r, 30))
    try {
      const worker = new Worker(
        new URL('./workers/exportWorker.ts', import.meta.url),
        { type: 'module' },
      )
      const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        worker.onmessage = (ev: MessageEvent) => {
          const msg = ev.data
          if (msg.type === 'result') resolve(msg.buffer as ArrayBuffer)
          else reject(new Error(msg.message || 'Export failed'))
        }
        worker.onerror = (e) => reject(e.error ?? new Error(e.message))
        worker.postMessage({ type: 'export', meshes, filaments })
      })
      worker.terminate()
      const blob = new Blob([buffer], { type: 'model/3mf' })
      const base = (fileName ?? 'chromasheet').replace(/\.[^.]+$/, '')
      downloadBlob(blob, `${base}-cmybw.3mf`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed.')
      setStatus('error')
    } finally {
      setExporting(false)
    }
  }

  const totalLayers = mixLayers + whiteBackingLayers
  const layerHeight = thicknessMm / totalLayers

  useEffect(() => {
    setLayerIndex((z) => Math.min(z, Math.max(0, totalLayers - 1)))
  }, [totalLayers])

  return (
    <div className="min-h-screen">
      <header className="relative overflow-hidden border-b border-[var(--color-slate-line)]/80">
        <div className="pointer-events-none absolute inset-0 opacity-40">
          <div className="absolute -left-20 top-0 h-40 w-40 rounded-full bg-[var(--color-signal)] blur-3xl" />
          <div className="absolute right-10 top-8 h-32 w-32 rounded-full bg-[var(--color-magenta-filament)] blur-3xl" />
        </div>
        <div className="relative mx-auto flex max-w-[1400px] flex-col gap-3 px-5 py-8 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="font-display text-4xl font-extrabold tracking-tight text-white md:text-5xl">
              ChromaSheet
            </p>
            <p className="mt-2 max-w-xl text-sm text-[var(--color-fog)] md:text-base">
              Turn a photo into a translucent CMYBW filament stack — preview the
              expected mix or slide through each layer, then download a
              color-named 3MF for Bambu Studio, Orca, or PrusaSlicer.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-[var(--color-fog)]">
            <span className="rounded-md border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)] px-2 py-1">
              {totalLayers} layers · {layerHeight.toFixed(3)} mm each
            </span>
            {avgError != null && status === 'ready' && (
              <span className="rounded-md border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)] px-2 py-1">
                Avg ΔE {avgError.toFixed(1)}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1400px] gap-5 px-5 py-6 lg:grid-cols-[280px_1fr_300px]">
        {/* Left controls */}
        <aside className="flex flex-col gap-5">
          <section
            className="rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-4"
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
          >
            <Label className="mb-2 block">Photo</Label>
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--color-slate-line)] bg-[var(--color-ink)]/60 px-3 py-8 text-center transition hover:border-[var(--color-signal)]">
              <ImagePlus className="h-7 w-7 text-[var(--color-signal)]" />
              <span className="text-sm text-[var(--color-mist)]">
                Upload PNG, JPG, or WebP
              </span>
              <span className="text-xs text-[var(--color-fog)]">
                or drag and drop here
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp,image/gif,image/bmp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void onUpload(f)
                }}
              />
            </label>
            {fileName && (
              <p className="mt-2 truncate text-xs text-[var(--color-fog)]">
                {fileName}
              </p>
            )}
            <Button
              variant="secondary"
              size="sm"
              className="mt-3 w-full"
              onClick={async () => {
                try {
                  const res = await fetch('/calibration-wheel.webp')
                  const blob = await res.blob()
                  const file = new File([blob], 'calibration-wheel.webp', {
                    type: 'image/webp',
                  })
                  await onUpload(file)
                } catch (e) {
                  setError(
                    e instanceof Error
                      ? e.message
                      : 'Could not load calibration image.',
                  )
                  setStatus('error')
                }
              }}
            >
              Use calibration wheel
            </Button>
          </section>

          <section className="rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-4">
            <Label className="mb-3 block">Print size</Label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="width">Width mm</Label>
                <Input
                  id="width"
                  type="number"
                  min={10}
                  step={0.1}
                  value={widthMm}
                  onChange={(e) => setWidthLocked(Number(e.target.value) || 10)}
                />
              </div>
              <div>
                <Label htmlFor="height">Height mm</Label>
                <Input
                  id="height"
                  type="number"
                  min={10}
                  step={0.1}
                  value={heightMm}
                  onChange={(e) =>
                    setHeightLocked(Number(e.target.value) || 10)
                  }
                />
              </div>
            </div>
            <div className="mt-3">
              <div className="mb-1 flex justify-between text-xs text-[var(--color-fog)]">
                <span>Scale</span>
                <span>{scalePercent}%</span>
              </div>
              <Slider
                value={[scalePercent]}
                min={25}
                max={200}
                step={1}
                onValueChange={([v]) => setWidthFromPercent(v)}
              />
            </div>
            <p className="mt-2 text-xs text-[var(--color-fog)]">
              Aspect ratio stays locked to your photo.
            </p>
          </section>

          <section className="rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-4">
            <Label className="mb-3 block">Print settings</Label>
            <div className="space-y-3">
              <div>
                <Label htmlFor="pixel">Pixel size mm</Label>
                <Input
                  id="pixel"
                  type="number"
                  min={0.2}
                  max={5}
                  step={0.1}
                  value={pixelSizeMm}
                  onChange={(e) =>
                    setPixelSizeMm(Number(e.target.value) || 1)
                  }
                />
                <p className="mt-1 text-xs text-[var(--color-fog)]">
                  Each color cell is {pixelSizeMm}×{pixelSizeMm} mm (default
                  1×1).
                </p>
              </div>
              <div>
                <Label htmlFor="thickness">Total thickness mm</Label>
                <Input
                  id="thickness"
                  type="number"
                  min={0.4}
                  max={4}
                  step={0.05}
                  value={thicknessMm}
                  onChange={(e) =>
                    setThicknessMm(Number(e.target.value) || 1.5)
                  }
                />
              </div>
              <div>
                <Label htmlFor="repeats">Color mix repeats</Label>
                <Input
                  id="repeats"
                  type="number"
                  min={MIN_PATTERN_REPEATS}
                  max={MAX_PATTERN_REPEATS}
                  step={1}
                  value={patternRepeats}
                  onChange={(e) => {
                    const v = Math.round(Number(e.target.value) || 2)
                    setPatternRepeats(
                      Math.min(
                        MAX_PATTERN_REPEATS,
                        Math.max(MIN_PATTERN_REPEATS, v),
                      ),
                    )
                  }}
                />
                <p className="mt-1 text-xs text-[var(--color-fog)]">
                  Repeat the {LAYERS_PER_PATTERN}-layer CMYK mix pattern this many
                  times (1–6). White is only used as top backing, not in the
                  mix. Currently {mixLayers} mix layers + {whiteBackingLayers}{' '}
                  white backing = {totalLayers} total.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="borderW">Border mm</Label>
                  <Input
                    id="borderW"
                    type="number"
                    min={0.4}
                    step={0.1}
                    value={borderWidthMm}
                    onChange={(e) =>
                      setBorderWidthMm(Number(e.target.value) || 1.2)
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="borderR">Corner radius</Label>
                  <Input
                    id="borderR"
                    type="number"
                    min={0}
                    step={0.5}
                    value={borderRadiusMm}
                    onChange={(e) =>
                      setBorderRadiusMm(Number(e.target.value) || 0)
                    }
                  />
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-4">
            <Label className="mb-3 block">Bottom layer color order</Label>
            <div className="mb-3 flex gap-2">
              {(
                [
                  ['closest', 'Closest first'],
                  ['fixed', 'Fixed order'],
                ] as [FirstLayerPolicy, string][]
              ).map(([id, label]) => (
                <Button
                  key={id}
                  size="sm"
                  variant={firstLayer.policy === id ? 'default' : 'secondary'}
                  onClick={() =>
                    setFirstLayer((p: FirstLayerSettings) => ({ ...p, policy: id }))
                  }
                >
                  {label}
                </Button>
              ))}
            </div>
            <p className="mb-3 text-xs text-[var(--color-fog)]">
              {firstLayer.policy === 'closest'
                ? 'Each cell puts the filament nearest its target color on the first layer.'
                : 'Drag priority with the arrows — top of the list claims the first layer.'}
            </p>
            <ul className="space-y-2">
              {firstLayer.priorityOrder
                .filter((id) => MIX_FILAMENT_IDS.includes(id))
                .map((id, index) => (
                <li
                  key={id}
                  className="flex items-center gap-2 rounded-md border border-[var(--color-slate-line)] bg-[var(--color-ink)]/50 px-2 py-1.5"
                >
                  <span
                    className="h-3 w-3 rounded-sm"
                    style={{ background: filamentDisplayColor(filaments[id]) }}
                  />
                  <span className="flex-1 text-sm">{filaments[id].name}</span>
                  <span className="text-[10px] text-[var(--color-fog)]">
                    #{index + 1}
                  </span>
                  <button
                    type="button"
                    className="rounded p-1 text-[var(--color-fog)] hover:text-white"
                    onClick={() => movePriority(id, -1)}
                    aria-label={`Move ${id} up`}
                  >
                    <MoveVertical className="h-3.5 w-3.5 rotate-180" />
                  </button>
                  <button
                    type="button"
                    className="rounded p-1 text-[var(--color-fog)] hover:text-white"
                    onClick={() => movePriority(id, 1)}
                    aria-label={`Move ${id} down`}
                  >
                    <MoveVertical className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </aside>

        {/* Center viewer */}
        <section className="flex min-h-[520px] flex-col gap-4">
          <div className="relative flex min-h-[520px] flex-1 flex-col overflow-hidden rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/80">
            {status === 'idle' && (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
                <p className="font-display text-2xl font-bold text-white">
                  Start with a photo
                </p>
                <p className="max-w-sm text-sm text-[var(--color-fog)]">
                  Upload an image on the left. ChromaSheet will stack cyan,
                  magenta, yellow, black, and white layers to match it.
                </p>
              </div>
            )}
            {status === 'loading' && (
              <div className="flex h-full items-center justify-center gap-2 text-[var(--color-fog)]">
                <Loader2 className="h-5 w-5 animate-spin" /> Reading image…
              </div>
            )}
            {status === 'error' && (
              <div className="flex h-full items-center justify-center p-6 text-center text-[var(--color-warn)]">
                {error ?? 'Something went wrong.'}
              </div>
            )}
            {(status === 'solving' || status === 'ready') && (
              <SheetPreview2D
                className="absolute inset-0"
                grid={grid}
                cells={cells}
                predicted={predicted}
                filaments={filaments}
                mixLayers={mixLayers}
                patternRepeats={patternRepeats}
                whiteBackingLayers={whiteBackingLayers}
                borderWidthMm={borderWidthMm}
                borderRadiusMm={borderRadiusMm}
                mode={previewMode}
                onModeChange={setPreviewMode}
                layerIndex={layerIndex}
                onLayerIndexChange={setLayerIndex}
              />
            )}
            {status === 'solving' && (
              <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/70 to-transparent p-4">
                <div className="mb-1 flex justify-between text-xs text-[var(--color-mist)]">
                  <span>Mixing colors…</span>
                  <span>{Math.round(progress * 100)}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[var(--color-slate-line)]">
                  <div
                    className="h-full bg-[var(--color-signal)] transition-all"
                    style={{ width: `${progress * 100}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right: filaments + export */}
        <aside className="flex flex-col gap-5">
          <section className="rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-4">
            <Label className="mb-2 block">Saved settings</Label>
            <p className="mb-3 text-xs text-[var(--color-fog)]">
              Filament colors, transmission, pixel size, thickness, mix repeats,
              border, and bottom-layer order are remembered in this browser.
            </p>
            <div className="flex gap-2">
              <Button
                variant="default"
                size="sm"
                className="flex-1"
                onClick={onSaveSettings}
              >
                Save settings
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="flex-1"
                onClick={onResetSettings}
              >
                Reset defaults
              </Button>
            </div>
            {settingsNote && (
              <p className="mt-2 text-xs text-[var(--color-signal)]">
                {settingsNote}
              </p>
            )}
          </section>

          <section className="rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-4">
            <Label className="mb-3 block">Tune filaments</Label>
            <p className="mb-3 text-xs text-[var(--color-fog)]">
              Pick a color to edit. Values stay saved for next time you open
              this page.
            </p>
            <div className="mb-3">
              <Label htmlFor="filament-pick">Filament</Label>
              <div className="relative mt-1">
                <select
                  id="filament-pick"
                  className="flex h-10 w-full appearance-none rounded-md border border-[var(--color-slate-line)] bg-[var(--color-ink)] px-3 pr-9 text-sm text-[var(--color-mist)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-signal)]"
                  value={editingFilament}
                  onChange={(e) =>
                    setEditingFilament(e.target.value as FilamentId)
                  }
                >
                  {FILAMENT_IDS.map((id) => (
                    <option key={id} value={id}>
                      {filaments[id].name}
                    </option>
                  ))}
                </select>
                <span
                  className="pointer-events-none absolute right-9 top-1/2 h-3 w-3 -translate-y-1/2 rounded-sm border border-white/20"
                  style={{
                    background: filamentDisplayColor(
                      filaments[editingFilament],
                    ),
                  }}
                />
              </div>
            </div>
            {(() => {
              const id = editingFilament
              const f = filaments[id]
              return (
                <div className="rounded-lg border border-[var(--color-slate-line)] bg-[var(--color-ink)]/40 p-3">
                  <div className="grid grid-cols-3 gap-2">
                    {(['r', 'g', 'b'] as const).map((ch) => (
                      <div key={ch}>
                        <Label>{ch.toUpperCase()}</Label>
                        <Input
                          type="number"
                          min={0}
                          max={255}
                          value={f.rgb[ch]}
                          onChange={(e) =>
                            updateFilament(id, {
                              rgb: {
                                ...f.rgb,
                                [ch]: Math.min(
                                  255,
                                  Math.max(0, Number(e.target.value) || 0),
                                ),
                              },
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                  <div className="mt-2">
                    <Label htmlFor={`tx-${id}`}>Transmission</Label>
                    <Input
                      id={`tx-${id}`}
                      type="number"
                      min={0.01}
                      max={0.99}
                      step={0.01}
                      value={f.transmission}
                      onChange={(e) => {
                        const v = Number(e.target.value)
                        if (Number.isNaN(v)) return
                        updateFilament(id, {
                          transmission: Math.min(0.99, Math.max(0.01, v)),
                        })
                      }}
                    />
                    <p className="mt-1 text-[10px] text-[var(--color-fog)]">
                      0.01 = nearly opaque · 0.99 = nearly clear
                    </p>
                  </div>
                  {id === 'white' ? (
                    <p className="mt-3 text-xs text-[var(--color-fog)]">
                      White is backing-only — it sits on top of the translucent
                      mix and is never used as a mix color.
                    </p>
                  ) : (
                    <div className="mt-2 flex items-center justify-between">
                      <Label>Allow on first layer</Label>
                      <Switch
                        checked={f.allowOnFirstLayer}
                        onCheckedChange={(v) =>
                          updateFilament(id, { allowOnFirstLayer: v })
                        }
                      />
                    </div>
                  )}
                </div>
              )
            })()}
            <ul className="mt-3 flex flex-wrap gap-2">
              {FILAMENT_IDS.map((id) => (
                <li
                  key={id}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-slate-line)] bg-[var(--color-slate-raised)] px-2 py-1 text-xs text-[var(--color-fog)]"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{
                      background: filamentDisplayColor(filaments[id]),
                    }}
                  />
                  {filaments[id].name}
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-4">
            <Label className="mb-2 block">Download for your slicer</Label>
            <p className="mb-3 text-xs text-[var(--color-fog)]">
              Objects are named Cyan, Magenta, Yellow, Black, and White. Open
              the 3MF in Bambu Studio, Orca, or PrusaSlicer. If colors did not
              auto-assign, select each named object and set its filament.
            </p>
            <Button
              className="w-full"
              size="lg"
              disabled={!meshes.length || exporting || status === 'solving'}
              onClick={() => void onExport()}
            >
              {exporting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Preparing 3MF…
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" /> Download 3MF
                </>
              )}
            </Button>
            {meshes.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs text-[var(--color-fog)]">
                {meshes.map((m) => (
                  <li key={m.name} className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-sm"
                      style={{
                        background: filamentDisplayColor(filaments[m.filament]),
                      }}
                    />
                    Object: {m.name}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </main>
    </div>
  )
}
