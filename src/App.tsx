import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  Calculator,
  Coffee,
  Download,
  FilePlus,
  ImagePlus,
  Lightbulb,
  Loader2,
  Target,
  Upload,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SupportButton } from '@/components/SupportButton'
import { SuggestionDialog } from '@/components/SuggestionDialog'
import {
  DownloadDialog,
  type DownloadChoice,
} from '@/components/DownloadDialog'
import { InstructionsDialog } from '@/components/InstructionsDialog'
import { DeferredNumberInput } from '@/components/ui/deferred-number-input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { FilamentColorEditor } from '@/components/FilamentColorEditor'
import { ProfileCreateDialog } from '@/components/ProfileCreateDialog'
import {
  SheetPreview2D,
  type PreviewMode,
} from '@/components/viewer/SheetPreview2D'
import {
  type BackingColor,
  type FilamentId,
  type FilamentProfile,
  filamentDisplayColor,
} from '@/lib/color/filaments'
import { DEFAULT_FIRST_LAYER } from '@/lib/color/firstLayer'
import type { CellSolveResult } from '@/lib/color/stackSolver'
import { mixPaletteSize } from '@/lib/color/stackSolver'
import { downloadBlob } from '@/lib/export/download'
import { deltaE, predictStackColor } from '@/lib/color/forwardModel'
import { buildSheetMeshes, type TriMesh } from '@/lib/geometry/sheet'
import {
  clampWidthToBuildPlate,
  DEFAULT_PRINT_LONG_SIDE_MM,
  CALIBRATION_WHEEL_SIZE_MM,
  defaultWidthMm,
  heightFromWidth,
  loadImageFile,
  MAX_GRID_CELLS,
  MAX_PRINT_MM,
  MIN_MEANINGFUL_CELL_MM,
  MIN_PRINT_MM,
  releaseImageFile,
  resampleToGrid,
  USE_ADJUSTABLE_PIXEL_SIZE,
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
  buildProfileCard,
  clearSettings,
  DEFAULT_SETTINGS,
  isDesktopApp,
  loadSettings,
  loadStoredProfile,
  MAX_BACKING_LAYERS,
  MAX_COLOR_PIECE_MM,
  MAX_MAX_COLORS,
  MAX_MIX_LAYERS,
  MAX_SVG_SMOOTH,
  MIN_BACKING_LAYERS,
  MIN_COLOR_PIECE_MM,
  MIN_MAX_COLORS,
  MIN_MIX_LAYERS,
  MIN_PRINT_BRIGHTNESS,
  MAX_PRINT_BRIGHTNESS,
  MIN_SVG_SMOOTH,
  profileCardToJson,
  profileFileName,
  readProfileFile,
  saveSettings,
  saveStoredProfile,
  type AppSettings,
} from '@/lib/settings'
import { BUY_ME_A_COFFEE_URL, GITHUB_REPO_URL } from '@/lib/links'

type Status = 'idle' | 'loading' | 'solving' | 'ready' | 'error'
type RightPanel = 'controls' | 'profile'

function initialSettings(): AppSettings {
  if (typeof window === 'undefined') return structuredClone(DEFAULT_SETTINGS)
  return loadSettings()
}

function initialProfileName(): string {
  if (typeof window === 'undefined') return ''
  return loadStoredProfile()?.name ?? ''
}

function initialHasActiveProfile(): boolean {
  return Boolean(initialProfileName().trim())
}

function cloneFilaments(
  src: Record<FilamentId, FilamentProfile>,
): Record<FilamentId, FilamentProfile> {
  return structuredClone(src)
}

export default function App() {
  const boot = useMemo(() => initialSettings(), [])
  const [filaments, setFilaments] = useState(boot.filaments)
  const [pixelSizeMm, setPixelSizeMm] = useState(boot.pixelSizeMm)
  const [widthMm, setWidthMm] = useState(80)
  const [layerHeightMm, setLayerHeightMm] = useState(boot.layerHeightMm)
  const [mixLayers, setMixLayers] = useState(boot.mixLayers)
  const [backingColor, setBackingColor] = useState<BackingColor>(
    boot.backingColor,
  )
  const [backingLayers, setBackingLayers] = useState(boot.backingLayers)
  const [minColorPieceMm, setMinColorPieceMm] = useState(boot.minColorPieceMm)
  const [maxColors, setMaxColors] = useState(boot.maxColors)
  const [svgSmoothFactor, setSvgSmoothFactor] = useState(boot.svgSmoothFactor)
  const [printBrightness, setPrintBrightness] = useState(boot.printBrightness)
  const [borderWidthMm, setBorderWidthMm] = useState(boot.borderWidthMm)
  const [borderRadiusMm, setBorderRadiusMm] = useState(boot.borderRadiusMm)
  const [settingsNote, setSettingsNote] = useState<string | null>(() => {
    const name = initialProfileName()
    return name.trim()
      ? `Loaded profile “${name.trim()}” from last session.`
      : null
  })
  const [editingFilament, setEditingFilament] = useState<FilamentId>('cyan')
  const [stale, setStale] = useState(false)
  const [calibrationMode, setCalibrationMode] = useState(false)
  const [rightPanel, setRightPanel] = useState<RightPanel>('controls')
  const [creatingProfile, setCreatingProfile] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [hasActiveProfile, setHasActiveProfile] = useState(
    initialHasActiveProfile,
  )
  const [calEntering, setCalEntering] = useState(false)
  const [calUpdating, setCalUpdating] = useState(false)
  /** Only show updating UI if refresh takes long enough to notice. */
  const [calUpdatingVisible, setCalUpdatingVisible] = useState(false)
  const [correctedFilaments, setCorrectedFilaments] = useState(() =>
    cloneFilaments(boot.filaments),
  )
  const [editingCorrected, setEditingCorrected] =
    useState<FilamentId>('cyan')
  /** Frozen solve used only while calibrating — locations stay put. */
  const [calGrid, setCalGrid] = useState<ImageGrid | null>(null)
  const [calCells, setCalCells] = useState<CellSolveResult[] | null>(null)
  const [calMixLayers, setCalMixLayers] = useState(boot.mixLayers)

  const totalLayers = mixLayers + backingLayers
  const totalThicknessMm = totalLayers * layerHeightMm
  const firstLayer = DEFAULT_FIRST_LAYER
  const backLabel = backingColor === 'white' ? 'white' : 'black'
  const activeMixForPalette = calibrationMode ? calMixLayers : mixLayers
  const maxMixColors = mixPaletteSize(activeMixForPalette)
  const maxColorsCap = Math.min(MAX_MAX_COLORS, maxMixColors)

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
  const [downloadOpen, setDownloadOpen] = useState(false)
  const [showInstructions, setShowInstructions] = useState(false)
  /** Calculate the wheel once the new profile's settings have rendered. */
  const [autoCalcWheel, setAutoCalcWheel] = useState(false)

  const baseWidthRef = useRef(DEFAULT_PRINT_LONG_SIDE_MM)
  const workerRef = useRef<Worker | null>(null)
  const solveGen = useRef(0)

  const heightMm = useMemo(() => {
    if (!sourceImg) return Math.round(widthMm * 0.75 * 100) / 100
    return heightFromWidth(
      widthMm,
      sourceImg.naturalWidth,
      sourceImg.naturalHeight,
    )
  }, [widthMm, sourceImg])

  const activeFilaments = calibrationMode ? correctedFilaments : filaments
  const activeGrid = calibrationMode ? calGrid : grid
  const activeCells = calibrationMode ? calCells : cells
  const activeMixLayers = calibrationMode ? calMixLayers : mixLayers

  // In calibration, recompute the preview off the main input path so the
  // updating bar can paint before the mix work runs.
  const [calPredicted, setCalPredicted] = useState<
    ReturnType<typeof predictStackColor>[] | null
  >(null)
  const calUpdateGen = useRef(0)

  useEffect(() => {
    if (!calUpdating) {
      setCalUpdatingVisible(false)
      return
    }
    const t = window.setTimeout(() => setCalUpdatingVisible(true), 140)
    return () => window.clearTimeout(t)
  }, [calUpdating])

  useEffect(() => {
    if (!calibrationMode || !calCells?.length) {
      setCalPredicted(null)
      setCalUpdating(false)
      return
    }
    const gen = ++calUpdateGen.current
    setCalUpdating(true)
    const timer = window.setTimeout(() => {
      if (gen !== calUpdateGen.current) return
      const next = calCells.map((cell) =>
        predictStackColor(cell.stack, correctedFilaments),
      )
      setCalPredicted(next)
      setCalUpdating(false)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [calibrationMode, calCells, correctedFilaments])

  const predicted = useMemo(() => {
    if (calibrationMode) return calPredicted
    return cells
      ? cells.map((cell) => predictStackColor(cell.stack, filaments))
      : null
  }, [calibrationMode, calPredicted, cells, filaments])

  const avgError = useMemo(() => {
    if (!activeCells?.length || !predicted?.length) return null
    let sum = 0
    for (let i = 0; i < activeCells.length; i++) {
      sum += deltaE(predicted[i], activeCells[i].target)
    }
    return sum / activeCells.length
  }, [activeCells, predicted])

  /** Unique colors visible in the Expected output (from the subtractive mix). */
  const outputColorCount = useMemo(() => {
    if (!predicted?.length) return null
    const used = new Set<string>()
    for (const { r, g, b } of predicted) used.add(`${r},${g},${b}`)
    return used.size
  }, [predicted])

  useEffect(() => {
    return () => {
      workerRef.current?.terminate()
    }
  }, [])

  useEffect(() => {
    setLayerIndex((z) => Math.min(z, Math.max(0, totalLayers - 1)))
  }, [totalLayers])

  // Keep vectorize cap within the physical mix palette for current layer count.
  useEffect(() => {
    const cap = Math.min(MAX_MAX_COLORS, mixPaletteSize(mixLayers))
    setMaxColors((v) => (v > cap ? cap : v))
  }, [mixLayers])

  // Mark results stale when inputs change after a calculate
  useEffect(() => {
    if (status === 'ready' || cells) setStale(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: only mark stale on input edits
  }, [
    pixelSizeMm,
    widthMm,
    layerHeightMm,
    mixLayers,
    backingLayers,
    backingColor,
    borderWidthMm,
    borderRadiusMm,
    minColorPieceMm,
    maxColors,
    filaments,
    printBrightness,
  ])

  const runCalculate = useCallback(
    (
      imgOverride?: HTMLImageElement,
      widthOverride?: number,
    ): Promise<{ cells: CellSolveResult[]; grid: ImageGrid } | null> => {
      return new Promise((resolve) => {
        const img = imgOverride ?? sourceImg
        const wMm = widthOverride ?? widthMm
        if (!img) {
          setError('Upload a photo first.')
          setStatus('error')
          resolve(null)
          return
        }

        let nextGrid: ImageGrid
        try {
          nextGrid = resampleToGrid(img, wMm, pixelSizeMm, minColorPieceMm)
          setGrid(nextGrid)
          setCells(null)
          setMeshes([])
          setError(null)
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e))
          setStatus('error')
          resolve(null)
          return
        }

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
        setStale(false)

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
            worker.removeEventListener('message', onMessage)
            resolve({ cells: msg.cells, grid: nextGrid })
          } else if (msg.type === 'error') {
            setError(msg.message)
            setStatus('error')
            worker.removeEventListener('message', onMessage)
            resolve(null)
          }
        }
        worker.addEventListener('message', onMessage)

        const req: WorkerRequest = {
          type: 'solve',
          pixels: nextGrid.pixels,
          width: nextGrid.width,
          cellMm: nextGrid.cellMm,
          mixLayers,
          backingLayers,
          minColorPieceMm,
          maxColors,
          printBrightness,
          firstLayer,
          filaments,
        }
        worker.postMessage(req)
      })
    },
    [
      sourceImg,
      widthMm,
      pixelSizeMm,
      mixLayers,
      backingLayers,
      minColorPieceMm,
      maxColors,
      printBrightness,
      firstLayer,
      filaments,
    ],
  )

  const onUpload = useCallback(async (file: File, longSideMm?: number) => {
    setStatus('loading')
    setError(null)
    setFileName(file.name)
    setCells(null)
    setMeshes([])
    setGrid(null)
    setStale(false)
    try {
      const img = await loadImageFile(file)
      const w = defaultWidthMm(img, longSideMm)
      baseWidthRef.current = w
      setWidthMm(w)
      setSourceImg((prev) => {
        releaseImageFile(prev)
        return img
      })
      setStatus('idle')
      return img
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that image.')
      setStatus('error')
      return null
    }
  }, [])

  const loadCalibrationWheel = useCallback(async () => {
    const res = await fetch(`${import.meta.env.BASE_URL}calibration-wheel.webp`)
    if (!res.ok) {
      throw new Error('Could not load calibration wheel.')
    }
    const blob = await res.blob()
    const file = new File([blob], 'calibration-wheel.webp', {
      type: 'image/webp',
    })
    return onUpload(file, CALIBRATION_WHEEL_SIZE_MM)
  }, [onUpload])

  const onUseCalibrationWheel = useCallback(async () => {
    try {
      setError(null)
      const img = await loadCalibrationWheel()
      if (!img) return
      await runCalculate(img, defaultWidthMm(img, CALIBRATION_WHEEL_SIZE_MM))
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not load calibration wheel.',
      )
      setStatus('error')
    }
  }, [loadCalibrationWheel, runCalculate])

  useEffect(() => {
    if (!autoCalcWheel || !sourceImg) return
    setAutoCalcWheel(false)
    void runCalculate(sourceImg, widthMm)
  }, [autoCalcWheel, sourceImg, widthMm, runCalculate])

  const flipSourceHorizontal = useCallback(async () => {
    if (!sourceImg) return
    try {
      const canvas = document.createElement('canvas')
      canvas.width = sourceImg.naturalWidth
      canvas.height = sourceImg.naturalHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Could not flip image.')
      ctx.translate(canvas.width, 0)
      ctx.scale(-1, 1)
      ctx.drawImage(sourceImg, 0, 0)
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png'),
      )
      if (!blob) throw new Error('Could not flip image.')
      const base = (fileName ?? 'image').replace(/\.[^.]+$/, '')
      const file = new File([blob], `${base}-flipped.png`, {
        type: 'image/png',
      })
      await onUpload(file)
      setSettingsNote('Photo flipped horizontally — recalculate when ready.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not flip image.')
      setStatus('error')
    }
  }, [sourceImg, fileName, onUpload])

  const enterCalibrationMode = useCallback(async () => {
    if (!hasActiveProfile) {
      setSettingsNote('Load or create a profile before recalibrating.')
      return
    }
    try {
      setError(null)
      setCalEntering(true)
      setCalUpdating(false)
      setPreviewMode('expected')
      setCorrectedFilaments(cloneFilaments(filaments))
      setEditingCorrected(editingFilament)

      let img = sourceImg
      let w = widthMm
      if (fileName !== 'calibration-wheel.webp' || !img) {
        const loaded = await loadCalibrationWheel()
        if (!loaded) {
          setStatus('error')
          setCalEntering(false)
          return
        }
        img = loaded
        w = defaultWidthMm(loaded)
      }

      setCalibrationMode(true)
      setRightPanel('profile')
      const result = await runCalculate(img, w)
      if (!result) {
        setCalibrationMode(false)
        setCalEntering(false)
        return
      }
      setCalCells(result.cells)
      setCalGrid(result.grid)
      setCalMixLayers(mixLayers)
      setCalEntering(false)
      setSettingsNote(
        'Recalibration: tweak corrected colors until the preview matches your print, then apply or download.',
      )
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not enter recalibration.',
      )
      setStatus('error')
      setCalibrationMode(false)
      setCalEntering(false)
    }
  }, [
    hasActiveProfile,
    filaments,
    editingFilament,
    fileName,
    sourceImg,
    widthMm,
    loadCalibrationWheel,
    runCalculate,
    mixLayers,
  ])

  const exitCalibrationMode = () => {
    setCalibrationMode(false)
    setRightPanel('controls')
    setCalEntering(false)
    setCalUpdating(false)
    setCalPredicted(null)
    setCalCells(null)
    setCalGrid(null)
    setSettingsNote(null)
  }

  const updateCorrectedFilament = (
    id: FilamentId,
    patch: Partial<FilamentProfile>,
  ) => {
    setCorrectedFilaments((prev) => ({
      ...prev,
      [id]: { ...prev[id], ...patch },
    }))
  }

  const resetCorrectedToMain = () => {
    setCorrectedFilaments(cloneFilaments(filaments))
    setSettingsNote('Corrected colors reset to current main settings.')
  }

  // Build meshes when cells ready and still match current mix depth + grid.
  // Rebuilding with a longer mixLayers than the solved stacks (or a resized
  // grid) crashes and React unmounts the whole UI to a blank background.
  useEffect(() => {
    if (!grid || !cells?.length) {
      setMeshes([])
      return
    }
    if (cells.length !== grid.width * grid.height) {
      setMeshes([])
      return
    }
    const solvedMix = cells[0]?.stack?.length ?? 0
    if (solvedMix !== mixLayers) {
      setMeshes([])
      return
    }
    try {
      const built = buildSheetMeshes({
        width: grid.width,
        height: grid.height,
        cellMm: grid.cellMm,
        cells,
        mixLayers,
        backingLayers,
        backingColor,
        totalThicknessMm,
        borderWidthMm,
        borderRadiusMm,
        vectorize: maxColors > 0,
        svgSmoothFactor,
      })
      setMeshes(built)
    } catch (e) {
      console.error(e)
      setMeshes([])
      setError(e instanceof Error ? e.message : 'Could not build print geometry.')
    }
  }, [
    grid,
    cells,
    mixLayers,
    backingLayers,
    backingColor,
    totalThicknessMm,
    borderWidthMm,
    borderRadiusMm,
    maxColors,
    svgSmoothFactor,
  ])

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      if (calibrationMode || !hasActiveProfile) return
      const file = e.dataTransfer.files?.[0]
      if (file) void onUpload(file)
    },
    [onUpload, calibrationMode, hasActiveProfile],
  )

  const updateFilament = (id: FilamentId, patch: Partial<FilamentProfile>) => {
    setFilaments((prev) => ({
      ...prev,
      [id]: { ...prev[id], ...patch },
    }))
  }

  const profileInputRef = useRef<HTMLInputElement | null>(null)
  const [profileName, setProfileName] = useState(initialProfileName)
  const persistReady = useRef(false)

  const currentSettings = useMemo(
    (): AppSettings => ({
      filaments,
      firstLayer: DEFAULT_FIRST_LAYER,
      pixelSizeMm,
      layerHeightMm,
      mixLayers,
      backingColor,
      backingLayers,
      borderWidthMm,
      borderRadiusMm,
      minColorPieceMm,
      maxColors,
      svgSmoothFactor,
      printBrightness,
    }),
    [
      filaments,
      pixelSizeMm,
      layerHeightMm,
      mixLayers,
      backingColor,
      backingLayers,
      borderWidthMm,
      borderRadiusMm,
      minColorPieceMm,
      maxColors,
      svgSmoothFactor,
      printBrightness,
    ],
  )

  const applySettings = useCallback((s: AppSettings) => {
    setFilaments(structuredClone(s.filaments))
    setPixelSizeMm(s.pixelSizeMm)
    setLayerHeightMm(s.layerHeightMm)
    setMixLayers(s.mixLayers)
    setBackingColor(s.backingColor)
    setBackingLayers(s.backingLayers)
    setBorderWidthMm(s.borderWidthMm)
    setBorderRadiusMm(s.borderRadiusMm)
    setMinColorPieceMm(s.minColorPieceMm)
    setMaxColors(s.maxColors)
    setSvgSmoothFactor(s.svgSmoothFactor)
    setPrintBrightness(s.printBrightness)
    setStale(true)
  }, [])

  // Desktop: profile is loaded sync from userData before first paint.
  // Browser: enable persistence after first paint so we do not overwrite
  // with a blank write on mount.
  useEffect(() => {
    persistReady.current = true
  }, [])

  // Remember profile-related settings across sessions (only while a profile is active).
  useEffect(() => {
    if (!persistReady.current) return
    if (!hasActiveProfile || !profileName.trim()) return
    saveSettings(currentSettings, profileName)
  }, [currentSettings, profileName, hasActiveProfile])

  const downloadProfileCard = useCallback(
    (settings: AppSettings, name?: string) => {
      const card = buildProfileCard(settings, name || profileName || undefined)
      const blob = new Blob([profileCardToJson(card)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = profileFileName(card)
      a.click()
      URL.revokeObjectURL(url)
      setSettingsNote(`Downloaded profile “${card.name}”.`)
    },
    [profileName],
  )

  const onDownloadProfile = () => {
    downloadProfileCard(currentSettings)
  }

  const onUploadProfile = async (file: File) => {
    try {
      const { settings, name } = await readProfileFile(file)
      const card = buildProfileCard(settings, name)
      saveStoredProfile(card)
      applySettings(settings)
      setProfileName(name)
      setHasActiveProfile(true)
      setCorrectedFilaments(cloneFilaments(settings.filaments))
      setSettingsNote(`Loaded profile “${name}”.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load that profile.')
      setStatus('error')
    }
  }

  const finishCreateProfile = async (args: {
    name: string
    filaments: Record<FilamentId, FilamentProfile>
  }) => {
    setCreatingProfile(false)
    const nextSettings: AppSettings = {
      filaments: structuredClone(args.filaments),
      firstLayer: DEFAULT_FIRST_LAYER,
      pixelSizeMm,
      layerHeightMm,
      mixLayers,
      backingColor,
      backingLayers,
      borderWidthMm,
      borderRadiusMm,
      minColorPieceMm,
      maxColors,
      svgSmoothFactor,
      printBrightness,
    }
    applySettings(nextSettings)
    setFilaments(nextSettings.filaments)
    setCorrectedFilaments(cloneFilaments(nextSettings.filaments))
    setProfileName(args.name)
    setHasActiveProfile(true)
    saveStoredProfile(buildProfileCard(nextSettings, args.name))
    setSettingsNote(`Loaded profile “${args.name}”.`)
    setRightPanel('controls')
    try {
      const img = await loadCalibrationWheel()
      if (img) setAutoCalcWheel(true)
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not load calibration wheel.',
      )
      setStatus('error')
    }
  }

  const applyCorrectedColors = () => {
    const next = cloneFilaments(correctedFilaments)
    setFilaments(next)
    setStale(true)
    const settings: AppSettings = {
      ...currentSettings,
      filaments: next,
    }
    saveStoredProfile(buildProfileCard(settings, profileName || 'Saved profile'))
    setSettingsNote(
      'Corrected colors applied and saved for next visit.',
    )
  }

  const downloadCorrectedProfile = () => {
    const settings: AppSettings = {
      ...currentSettings,
      filaments: cloneFilaments(correctedFilaments),
    }
    const name = profileName.trim()
      ? `${profileName.trim()} (calibrated)`
      : 'EasyGamut calibrated'
    downloadProfileCard(settings, name)
    setFilaments(settings.filaments)
    setProfileName(name)
    saveStoredProfile(buildProfileCard(settings, name))
    setStale(true)
  }

  const onResetSettings = () => {
    if (calibrationMode) return
    const where = isDesktopApp() ? 'this app' : 'this browser'
    const ok = window.confirm(
      `Clear the loaded profile and restore stock defaults?\n\nThis removes the remembered profile from ${where}.`,
    )
    if (!ok) return
    const d = structuredClone(DEFAULT_SETTINGS)
    clearSettings()
    applySettings(d)
    setProfileName('')
    setHasActiveProfile(false)
    setCorrectedFilaments(cloneFilaments(d.filaments))
    setSettingsNote('No profile loaded.')
  }

  const SCALE_MIN = MIN_PRINT_MM
  const SCALE_MAX = MAX_PRINT_MM

  const longSideMm = Math.max(widthMm, heightMm)

  const setLongSideMm = (longMm: number) => {
    if (!sourceImg) {
      setWidthMm(longMm)
      return
    }
    const aspect =
      sourceImg.naturalWidth / Math.max(1, sourceImg.naturalHeight)
    let w: number
    if (aspect >= 1) {
      w = longMm
    } else {
      w = widthFromHeight(
        longMm,
        sourceImg.naturalWidth,
        sourceImg.naturalHeight,
      )
    }
    setWidthMm(
      clampWidthToBuildPlate(
        w,
        sourceImg.naturalWidth,
        sourceImg.naturalHeight,
      ),
    )
  }

  const setWidthLocked = (w: number) => {
    if (!sourceImg) {
      setWidthMm(Math.min(MAX_PRINT_MM, Math.max(MIN_PRINT_MM, w)))
      return
    }
    setWidthMm(
      clampWidthToBuildPlate(
        w,
        sourceImg.naturalWidth,
        sourceImg.naturalHeight,
      ),
    )
  }

  const setHeightLocked = (h: number) => {
    if (!sourceImg) return
    const w = widthFromHeight(
      h,
      sourceImg.naturalWidth,
      sourceImg.naturalHeight,
    )
    setWidthLocked(w)
  }

  const onExport = async ({ slicer, bambuPrinter }: DownloadChoice) => {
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
        // Clone into transferable buffers so the worker owns copies without
        // detaching the live preview meshes.
        const transfer: Transferable[] = []
        const payload = meshes.map((m) => {
          const vertices = m.vertices.slice()
          const indices = m.indices.slice()
          transfer.push(vertices.buffer, indices.buffer)
          return {
            name: m.name,
            filament: m.filament,
            vertices,
            indices,
          }
        })
        worker.postMessage(
          {
            type: 'export',
            meshes: payload,
            filaments,
            options: { slicer, layerHeightMm, bambuPrinter },
          },
          transfer,
        )
      })
      worker.terminate()
      const blob = new Blob([buffer], { type: 'model/3mf' })
      const base = (fileName ?? 'easygamut').replace(/\.[^.]+$/, '')
      const target =
        slicer === 'bambu' && bambuPrinter ? `bambu-${bambuPrinter}` : slicer
      downloadBlob(blob, `${base}-cmybw-${target}.3mf`)
      setDownloadOpen(false)
    } catch (e) {
      setDownloadOpen(false)
      setError(e instanceof Error ? e.message : 'Export failed.')
      setStatus('error')
    } finally {
      setExporting(false)
    }
  }

  const showPreview = calibrationMode
    ? calGrid != null && calCells != null && calPredicted != null
    : (status === 'solving' || status === 'ready') && grid != null
  const canCalculate =
    hasActiveProfile &&
    sourceImg != null &&
    status !== 'solving' &&
    !calibrationMode
  const canRecalibrate =
    hasActiveProfile &&
    !calibrationMode &&
    status !== 'solving' &&
    status !== 'loading' &&
    !calEntering
  const calWorking =
    calEntering || (calibrationMode && status === 'solving')
  // Header bar only for real work (open/solve) — not for instant corrected tweaks.
  const showCalBar = calWorking
  const calBarLabel = calWorking
    ? status === 'solving'
      ? 'Building calibration preview…'
      : 'Loading calibration image…'
    : 'Updating corrected preview…'
  const calBarPct = calWorking
    ? status === 'solving'
      ? progress
      : 0.12
    : null
  const showCalUpdateUi = calibrationMode && calUpdatingVisible

  return (
    <div className="min-h-screen">
      <header className="relative overflow-hidden border-b border-[var(--color-slate-line)]/80">
        <div className="pointer-events-none absolute inset-0 opacity-40">
          <div className="absolute -left-20 top-0 h-28 w-28 rounded-full bg-[var(--color-signal)] blur-3xl" />
          <div className="absolute right-10 top-4 h-24 w-24 rounded-full bg-[var(--color-magenta-filament)] blur-3xl" />
        </div>
        <div className="relative mx-auto flex max-w-[1600px] flex-col gap-2 px-5 py-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="font-display text-3xl font-extrabold tracking-tight text-white md:text-4xl">
              EasyGamut
            </p>
            <p className="mt-1 max-w-xl text-xs text-[var(--color-fog)] md:text-sm">
              Turn a photo into a translucent CMYBW filament stack — preview the
              expected mix or slide through each layer, then download a
              color-named 3MF for Bambu Studio, Orca, or PrusaSlicer.
            </p>
            <p className="mt-1.5 max-w-xl text-xs italic text-[var(--color-signal)] md:text-sm">
              Vibe(ration)-coded by a Mechanical Engineer — specifically
              focusing mostly in the visible electromagnetic spectrum.
            </p>
          </div>
          <div className="flex flex-col gap-3 md:items-end">
          <div className="flex flex-wrap items-center gap-2.5 md:justify-end">
            <Button
              className="h-10 rounded-full bg-gradient-to-r from-[#1ec8c3] to-[#3ee8ff] px-5 text-sm font-bold text-[var(--color-ink)] shadow-[0_0_20px_rgba(30,200,195,0.55)] transition hover:-translate-y-0.5 hover:shadow-[0_0_28px_rgba(62,232,255,0.8)]"
              onClick={() => setShowInstructions(true)}
            >
              <BookOpen className="h-4 w-4" />
              Instructions
            </Button>
            <Button
              className="h-10 rounded-full bg-gradient-to-r from-[#ffd23f] to-[#ffb020] px-5 text-sm font-bold text-[var(--color-ink)] shadow-[0_0_20px_rgba(255,210,63,0.55)] transition hover:-translate-y-0.5 hover:shadow-[0_0_28px_rgba(255,190,40,0.8)]"
              onClick={() => setSuggesting(true)}
            >
              <Lightbulb className="h-4 w-4" />
              Suggest a feature
            </Button>
            <SupportButton />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-fog)] md:justify-end">
            {calibrationMode && (
              <span className="rounded-md border border-[var(--color-signal)]/50 bg-[var(--color-signal)]/15 px-2 py-1 text-[var(--color-signal)]">
                Recalibration
              </span>
            )}
            <span className="rounded-md border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)] px-2 py-1">
              {(calibrationMode ? calMixLayers : mixLayers) + backingLayers}{' '}
              layers · {layerHeightMm.toFixed(3)} mm each ·{' '}
              {(
                ((calibrationMode ? calMixLayers : mixLayers) +
                  backingLayers) *
                layerHeightMm
              ).toFixed(2)}{' '}
              mm thick
            </span>
            <span className="rounded-md border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)] px-2 py-1">
              {maxMixColors.toLocaleString()} possible mixes
              <span className="text-[var(--color-fog)]">
                {' '}
                ({activeMixForPalette} mix layers)
              </span>
            </span>
            {outputColorCount != null &&
              (calibrationMode || status === 'ready') && (
              <span className="rounded-md border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)] px-2 py-1">
                {outputColorCount} unique output color
                {outputColorCount === 1 ? '' : 's'}
                {maxColors > 0 ? ` / max ${maxColors}` : ''}
              </span>
            )}
            {avgError != null && (calibrationMode || status === 'ready') && (
              <span className="rounded-md border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)] px-2 py-1">
                Avg ΔE {avgError.toFixed(1)}
              </span>
            )}
            {stale && status === 'ready' && !calibrationMode && (
              <span className="rounded-md border border-[var(--color-warn)]/40 bg-[var(--color-slate-panel)] px-2 py-1 text-[var(--color-warn)]">
                Settings changed — recalculate
              </span>
            )}
          </div>
          </div>
        </div>

        {(showCalBar || (status === 'solving' && !calibrationMode && !calEntering)) && (
          <div className="relative border-t border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 px-5 py-2">
            <div className="mx-auto max-w-[1600px]">
              <div className="mb-1 flex justify-between text-xs text-[var(--color-mist)]">
                <span>
                  {showCalBar
                    ? calBarLabel
                    : 'Mixing colors…'}
                </span>
                <span>
                  {showCalBar
                    ? calBarPct == null
                      ? '…'
                      : `${Math.round(calBarPct * 100)}%`
                    : `${Math.round(progress * 100)}%`}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--color-slate-line)]">
                {showCalBar && calBarPct == null ? (
                  <div className="cal-indeterminate h-full w-1/3 rounded-full bg-[var(--color-signal)]" />
                ) : (
                  <div
                    className="h-full bg-[var(--color-signal)] transition-all"
                    style={{
                      width: `${Math.round(
                        (showCalBar ? (calBarPct ?? 0) : progress) * 100,
                      )}%`,
                    }}
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto grid max-w-[1600px] gap-4 px-5 py-4 lg:grid-cols-[270px_minmax(0,1fr)_270px] lg:items-start">
        <aside className="flex flex-col gap-4">
          <section className="rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-3">
            <Label className="mb-2 block">Profile</Label>
            <p
              className={`mb-3 text-xs leading-relaxed ${
                hasActiveProfile
                  ? 'text-[var(--color-signal)]'
                  : 'text-[var(--color-warn)]'
              }`}
            >
              {hasActiveProfile && profileName.trim()
                ? `Loaded profile: ${profileName.trim()}`
                : 'No profile loaded'}
            </p>
            <input
              ref={profileInputRef}
              type="file"
              accept=".json,.easygamut.json,.chromasheet.json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void onUploadProfile(f)
              }}
            />
            <div className="flex flex-col gap-2">
              <Button
                className="w-full"
                size="sm"
                disabled={calibrationMode || creatingProfile}
                onClick={() => setCreatingProfile(true)}
              >
                <FilePlus className="h-3.5 w-3.5" /> Create New Profile
              </Button>
              <Button
                variant="secondary"
                className="w-full"
                size="sm"
                disabled={calibrationMode || creatingProfile}
                onClick={() => profileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" /> Load Profile
              </Button>
              {hasActiveProfile && (
                <>
                  <Button
                    variant="secondary"
                    className="w-full"
                    size="sm"
                    disabled={calibrationMode}
                    onClick={onDownloadProfile}
                  >
                    <Download className="h-3.5 w-3.5" /> Download profile
                  </Button>
                  <Button
                    variant="ghost"
                    className="w-full"
                    size="sm"
                    disabled={calibrationMode}
                    onClick={onResetSettings}
                  >
                    Clear profile
                  </Button>
                </>
              )}
            </div>
            {settingsNote && (
              <p className="mt-2 text-xs text-[var(--color-signal)]">
                {settingsNote}
              </p>
            )}
          </section>

          <section className="rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-3">
            <Label className="mb-2 block">Recalibration</Label>
            <p className="mb-2 text-[10px] leading-relaxed text-[var(--color-fog)]">
              After printing the color wheel with your profile, open recalibration
              and adjust corrected colors until the preview matches the print.
            </p>
            {calibrationMode ? (
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={exitCalibrationMode}
              >
                <X className="h-4 w-4" /> Exit recalibration
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                disabled={!canRecalibrate}
                onClick={() => void enterCalibrationMode()}
              >
                {calEntering ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Opening…
                  </>
                ) : (
                  <>
                    <Target className="h-4 w-4" /> Recalibrate
                  </>
                )}
              </Button>
            )}
            {!hasActiveProfile && (
              <p className="mt-2 text-[10px] text-[var(--color-warn)]">
                Load or create a profile first.
              </p>
            )}
            {calibrationMode && (
              <p className="mt-2 text-[10px] leading-relaxed text-[var(--color-fog)]">
                Stacks stay fixed from your profile. Corrected colors only
                change how the preview looks — match your print, then save.
              </p>
            )}
            {calibrationMode && (
              <div className="mt-2 rounded-md border border-[var(--color-slate-line)] bg-[var(--color-ink)]/50 px-2 py-1.5 text-[10px] text-[var(--color-mist)]">
                {calWorking ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin text-[var(--color-signal)]" />
                    {calBarLabel}
                  </span>
                ) : showCalUpdateUi ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin text-[var(--color-signal)]" />
                    Updating corrected preview…
                  </span>
                ) : (
                  <span className="text-[var(--color-signal)]">
                    Preview up to date
                  </span>
                )}
              </div>
            )}
            {calibrationMode && (
              <div className="mt-2 flex flex-col gap-2">
                <Button
                  variant="default"
                  size="sm"
                  className="w-full"
                  onClick={downloadCorrectedProfile}
                >
                  <Download className="h-3.5 w-3.5" /> Download corrected
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={applyCorrectedColors}
                >
                  Apply to profile
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={resetCorrectedToMain}
                >
                  Reset corrected
                </Button>
              </div>
            )}
          </section>

          <section
            className="rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-3"
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
          >
            <Label className="mb-2 block">Photo</Label>
            <label
              className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--color-slate-line)] bg-[var(--color-ink)]/60 px-3 py-4 text-center transition hover:border-[var(--color-signal)] ${calibrationMode || !hasActiveProfile ? 'pointer-events-none opacity-50' : ''}`}
            >
              <ImagePlus className="h-6 w-6 text-[var(--color-signal)]" />
              <span className="text-sm text-[var(--color-mist)]">
                Upload PNG, JPG, or WebP
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp,image/gif,image/bmp"
                className="hidden"
                disabled={calibrationMode || !hasActiveProfile}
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
              className="mt-2 w-full"
              disabled={
                calibrationMode ||
                !hasActiveProfile ||
                status === 'loading'
              }
              onClick={() => void onUseCalibrationWheel()}
            >
              <Target className="h-3.5 w-3.5" /> Use calibration wheel
            </Button>
            <Button
              className="mt-2 w-full"
              size="lg"
              disabled={!canCalculate}
              onClick={() => void runCalculate()}
            >
              {status === 'solving' && !calibrationMode ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Calculating…
                </>
              ) : (
                <>
                  <Calculator className="h-4 w-4" /> Calculate
                </>
              )}
            </Button>
            {!hasActiveProfile && (
              <p className="mt-2 text-[10px] text-[var(--color-warn)]">
                Create or load a profile before calculating.
              </p>
            )}
          </section>

          <section className="rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-3">
            <Label className="mb-2 block">Download for your slicer</Label>
            <p className="mb-2 text-xs text-[var(--color-fog)]">
              Choose Bambu Studio, Orca, PrusaSlicer, or Creality Print and the
              file opens with layer height and filament colors already set.
            </p>
            <Button
              className="w-full"
              size="lg"
              disabled={
                !meshes.length ||
                exporting ||
                status === 'solving' ||
                calibrationMode ||
                !hasActiveProfile
              }
              onClick={() => setDownloadOpen(true)}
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
            {meshes.length > 0 && !calibrationMode && (
              <ul className="mt-2 space-y-1 text-xs text-[var(--color-fog)]">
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

        <section className="flex min-h-0 min-w-0 flex-col">
          <div
            className="relative mx-auto overflow-hidden rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/80"
            style={{
              width: 'min(100%, calc(100dvh - 9.5rem))',
              aspectRatio: '1 / 1',
            }}
          >
            {status === 'idle' && !sourceImg && (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                <p className="font-display text-xl font-bold text-white">
                  {hasActiveProfile
                    ? 'Start with a photo'
                    : 'Start with a profile'}
                </p>
                <p className="max-w-sm text-xs text-[var(--color-fog)]">
                  {hasActiveProfile
                    ? 'Upload an image or use the calibration wheel, then press Calculate.'
                    : 'Create a new profile or load an existing one before calculating.'}
                </p>
              </div>
            )}
            {status === 'idle' && sourceImg && (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                <p className="font-display text-xl font-bold text-white">
                  Ready to calculate
                </p>
                <p className="max-w-sm text-xs text-[var(--color-fog)]">
                  {hasActiveProfile
                    ? 'Press Calculate to build the CMYBW mix preview.'
                    : 'Load or create a profile, then press Calculate.'}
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
            {showPreview && (
              <SheetPreview2D
                className="absolute inset-0"
                grid={activeGrid}
                cells={activeCells}
                predicted={predicted}
                filaments={activeFilaments}
                mixLayers={activeMixLayers}
                backingLayers={backingLayers}
                backingColor={backingColor}
                borderWidthMm={borderWidthMm}
                borderRadiusMm={borderRadiusMm}
                mode={previewMode}
                onModeChange={setPreviewMode}
                layerIndex={layerIndex}
                onLayerIndexChange={setLayerIndex}
                calibrationHint={calibrationMode}
              />
            )}
          </div>
        </section>

        <aside className="flex flex-col gap-4">
          <div className="flex rounded-lg border border-[var(--color-slate-line)] bg-[var(--color-ink)]/60 p-0.5">
            <button
              type="button"
              className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition ${
                rightPanel === 'controls'
                  ? 'bg-[var(--color-signal)] text-[var(--color-ink)]'
                  : 'text-[var(--color-fog)] hover:text-[var(--color-mist)]'
              }`}
              onClick={() => setRightPanel('controls')}
            >
              Controls
            </button>
            <button
              type="button"
              className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition ${
                rightPanel === 'profile'
                  ? 'bg-[var(--color-signal)] text-[var(--color-ink)]'
                  : 'text-[var(--color-fog)] hover:text-[var(--color-mist)]'
              }`}
              onClick={() => setRightPanel('profile')}
            >
              Filament colors
            </button>
          </div>

          {rightPanel === 'controls' ? (
            <>
  <section
              className={`rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-3 ${calibrationMode ? 'pointer-events-none opacity-45' : ''}`}
            >
              <Label className="mb-2 block">Print size</Label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="width">Width mm</Label>
                  <DeferredNumberInput
                    id="width"
                    min={MIN_PRINT_MM}
                    max={MAX_PRINT_MM}
                    step={0.1}
                    decimals={2}
                    value={widthMm}
                    onCommit={setWidthLocked}
                  />
                </div>
                <div>
                  <Label htmlFor="height">Height mm</Label>
                  <DeferredNumberInput
                    id="height"
                    min={MIN_PRINT_MM}
                    max={MAX_PRINT_MM}
                    step={0.1}
                    decimals={2}
                    value={heightMm}
                    onCommit={setHeightLocked}
                  />
                </div>
              </div>
              <div className="mt-2">
                <div className="mb-1 flex justify-between text-xs text-[var(--color-fog)]">
                  <span>Long side</span>
                  <span>{longSideMm.toFixed(1)} mm (max {MAX_PRINT_MM})</span>
                </div>
                <Slider
                  value={[Math.min(SCALE_MAX, Math.max(SCALE_MIN, longSideMm))]}
                  min={SCALE_MIN}
                  max={SCALE_MAX}
                  step={1}
                  onValueChange={([v]) => setLongSideMm(v)}
                />
                <p className="mt-1 text-[10px] leading-relaxed text-[var(--color-fog)]">
                  Build plate fit — longest edge up to {MAX_PRINT_MM} mm. Aspect
                  stays locked to the photo.
                </p>
              </div>
            </section>

            <section
              className={`rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-3 ${calibrationMode ? 'pointer-events-none opacity-45' : ''}`}
            >
              <Label className="mb-2 block">Print settings</Label>
              <div className="space-y-2">
                {USE_ADJUSTABLE_PIXEL_SIZE ? (
                  <div>
                    <Label htmlFor="pixel">Pixel size mm</Label>
                    <DeferredNumberInput
                      id="pixel"
                      min={0.2}
                      max={5}
                      step={0.1}
                      decimals={2}
                      value={pixelSizeMm}
                      onCommit={setPixelSizeMm}
                    />
                    <p className="mt-1 text-[10px] text-[var(--color-fog)]">
                      Each color cell is {pixelSizeMm}×{pixelSizeMm} mm.
                    </p>
                  </div>
                ) : (
                  <div>
                    <Label>Color cells</Label>
                    <p className="mt-1 text-[10px] leading-relaxed text-[var(--color-fog)]">
                      {grid?.limitedFrom ? (
                        <>
                          Source {grid.limitedFrom.width}×
                          {grid.limitedFrom.height} → {grid.width}×{grid.height}{' '}
                          color cells
                          {grid.limitedFrom.reason === 'print-resolution'
                            ? ` (source was finer than ${MIN_MEANINGFUL_CELL_MM.toFixed(1)}×${MIN_MEANINGFUL_CELL_MM.toFixed(1)} mm at this print size — full printable detail kept)`
                            : ` (browser safety cap ${MAX_GRID_CELLS.toLocaleString()} cells)`}
                          . Each printed pixel is{' '}
                          <span className="text-[var(--color-chalk)]">
                            {grid.cellMm.toFixed(3)}×{grid.cellMm.toFixed(3)} mm
                          </span>
                          .
                        </>
                      ) : grid ? (
                        <>
                          One color cell per image pixel ({grid.width}×
                          {grid.height}). Each printed pixel is{' '}
                          <span className="text-[var(--color-chalk)]">
                            {grid.cellMm.toFixed(3)}×{grid.cellMm.toFixed(3)} mm
                          </span>{' '}
                          at this size.
                        </>
                      ) : sourceImg ? (
                        <>
                          One color cell per image pixel (
                          {sourceImg.naturalWidth}×{sourceImg.naturalHeight}
                          ). Printed pixel size = print width ÷ image width —
                          set size above, then Calculate.
                        </>
                      ) : (
                        <>
                          One color cell per image pixel. Printed pixel size is
                          taken from the print dimensions you set (up to{' '}
                          {MAX_PRINT_MM} mm).
                        </>
                      )}
                    </p>
                  </div>
                )}
                <div>
                  <Label htmlFor="layerH">Layer height mm</Label>
                  <DeferredNumberInput
                    id="layerH"
                    min={0.04}
                    max={0.4}
                    step={0.01}
                    decimals={3}
                    value={layerHeightMm}
                    onCommit={setLayerHeightMm}
                  />
                  <p className="mt-1 text-[10px] text-[var(--color-fog)]">
                    Total thickness {totalThicknessMm.toFixed(2)} mm ({totalLayers}{' '}
                    × {layerHeightMm} mm).
                  </p>
                </div>
                <div>
                  <Label htmlFor="mixLayers">Color mix layers</Label>
                  <DeferredNumberInput
                    id="mixLayers"
                    min={MIN_MIX_LAYERS}
                    max={MAX_MIX_LAYERS}
                    step={1}
                    decimals={0}
                    value={mixLayers}
                    onCommit={(v) =>
                      setMixLayers(
                        Math.min(
                          MAX_MIX_LAYERS,
                          Math.max(MIN_MIX_LAYERS, Math.round(v)),
                        ),
                      )
                    }
                  />
                  <p className="mt-1 text-[10px] text-[var(--color-fog)]">
                    Free CMYBW mix across {mixLayers} layers (any counts) →{' '}
                    {mixPaletteSize(mixLayers).toLocaleString()} possible output
                    colors. Try 5–20+; + {backingLayers} {backLabel} back ={' '}
                    {totalLayers} total.
                  </p>
                </div>
                <div>
                  <Label>Back panel color</Label>
                  <div className="mt-1 flex rounded-md border border-[var(--color-slate-line)] p-0.5">
                    <Button
                      type="button"
                      size="sm"
                      variant={backingColor === 'black' ? 'default' : 'secondary'}
                      className="h-7 flex-1 text-xs"
                      onClick={() => setBackingColor('black')}
                    >
                      Black
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={backingColor === 'white' ? 'default' : 'secondary'}
                      className="h-7 flex-1 text-xs"
                      onClick={() => setBackingColor('white')}
                    >
                      White
                    </Button>
                  </div>
                  <p className="mt-1 text-[10px] text-[var(--color-fog)]">
                    Opaque back of the print (Layer slide / 3MF). Hidden in
                    Expected output. Black backs look much darker in real light —
                    raise Print brightness or try a white back if prints feel muddy.
                  </p>
                </div>
                <div>
                  <Label htmlFor="backLayers">Back panel layers</Label>
                  <DeferredNumberInput
                    id="backLayers"
                    min={MIN_BACKING_LAYERS}
                    max={MAX_BACKING_LAYERS}
                    step={1}
                    decimals={0}
                    value={backingLayers}
                    onCommit={(v) =>
                      setBackingLayers(
                        Math.min(
                          MAX_BACKING_LAYERS,
                          Math.max(MIN_BACKING_LAYERS, Math.round(v)),
                        ),
                      )
                    }
                  />
                  <p className="mt-1 text-[10px] text-[var(--color-fog)]">
                    Exact number of {backLabel} layers on top of the color mix.
                  </p>
                </div>
                <div>
                  <Label htmlFor="printBrightness">Print brightness %</Label>
                  <DeferredNumberInput
                    id="printBrightness"
                    min={MIN_PRINT_BRIGHTNESS}
                    max={MAX_PRINT_BRIGHTNESS}
                    step={1}
                    decimals={0}
                    value={printBrightness}
                    onCommit={(v) =>
                      setPrintBrightness(
                        Math.min(
                          MAX_PRINT_BRIGHTNESS,
                          Math.max(MIN_PRINT_BRIGHTNESS, Math.round(v)),
                        ),
                      )
                    }
                  />
                  <p className="mt-1 text-[10px] text-[var(--color-fog)]">
                    Raises target lightness before solving (keeps hue). Try
                    15–30 if prints look darker than Expected — a black back
                    panel absorbs a lot of light. 0 = match the photo.
                  </p>
                </div>
                <div>
                  <Label htmlFor="maxColors">Max colors / vectorize (0 = off)</Label>
                  <DeferredNumberInput
                    id="maxColors"
                    min={MIN_MAX_COLORS}
                    max={maxColorsCap}
                    step={1}
                    decimals={0}
                    value={Math.min(maxColors, maxColorsCap)}
                    onCommit={(v) =>
                      setMaxColors(
                        Math.min(
                          maxColorsCap,
                          Math.max(MIN_MAX_COLORS, Math.round(v)),
                        ),
                      )
                    }
                  />
                  <p className="mt-1 text-[10px] text-[var(--color-fog)]">
                    Posterizes to solid regions (no dither speckles), then meshes
                    on a finer grid so edges soften without overlapping colors.
                    Cap is {maxColorsCap.toLocaleString()} with {mixLayers} mix
                    layers (physical max{' '}
                    {mixPaletteSize(mixLayers).toLocaleString()} mixes). 0 =
                    full pixel/dither mode.
                  </p>
                </div>
                <div>
                  <Label htmlFor="svgSmooth">Edge smooth factor</Label>
                  <DeferredNumberInput
                    id="svgSmooth"
                    min={MIN_SVG_SMOOTH}
                    max={MAX_SVG_SMOOTH}
                    step={0.1}
                    decimals={1}
                    value={svgSmoothFactor}
                    onCommit={(v) =>
                      setSvgSmoothFactor(
                        Math.min(
                          MAX_SVG_SMOOTH,
                          Math.max(MIN_SVG_SMOOTH, Math.round(v * 10) / 10),
                        ),
                      )
                    }
                  />
                  <p className="mt-1 text-[10px] text-[var(--color-fog)]">
                    Softens stair-steps on a finer mesh grid: 0 = coarse
                    pixels, 1 = default, 3 = finer. Keeps colors watertight
                    (no overlapping volumes). Used when Max colors &gt; 0.
                  </p>
                </div>
                <div>
                  <Label htmlFor="minPiece">Smallest color piece mm</Label>
                  <DeferredNumberInput
                    id="minPiece"
                    min={MIN_COLOR_PIECE_MM}
                    max={MAX_COLOR_PIECE_MM}
                    step={0.05}
                    decimals={2}
                    value={minColorPieceMm}
                    onCommit={(v) =>
                      setMinColorPieceMm(
                        Math.min(
                          MAX_COLOR_PIECE_MM,
                          Math.max(MIN_COLOR_PIECE_MM, v),
                        ),
                      )
                    }
                  />
                  <p className="mt-1 text-[10px] text-[var(--color-fog)]">
                    Specks at or below this size merge into neighbors. Also
                    floors how finely the photo is sampled (0.3 mm suits a
                    0.4 mm nozzle).
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label htmlFor="borderW">Frame border mm</Label>
                    <DeferredNumberInput
                      id="borderW"
                      min={0}
                      max={12}
                      step={0.1}
                      decimals={2}
                      value={borderWidthMm}
                      onCommit={setBorderWidthMm}
                    />
                  </div>
                  <div>
                    <Label htmlFor="borderR">Corner radius mm</Label>
                    <DeferredNumberInput
                      id="borderR"
                      min={0}
                      max={40}
                      step={0.5}
                      decimals={1}
                      value={borderRadiusMm}
                      onCommit={setBorderRadiusMm}
                    />
                  </div>
                </div>
                <p className="text-[10px] leading-relaxed text-[var(--color-fog)]">
                  Border extrudes outward from the photo edges (black frame).
                  Corner radius rounds the outer silhouette — cutting into the
                  frame, not the photo. Defaults 3 mm frame / 2 mm radius.
                </p>
                <div className="rounded-md border border-[var(--color-slate-line)] bg-[var(--color-ink)]/50 px-2 py-1.5 text-[10px] text-[var(--color-mist)]">
                  Framed print ≈{' '}
                  {(widthMm + 2 * borderWidthMm).toFixed(1)} ×{' '}
                  {(heightMm + 2 * borderWidthMm).toFixed(1)} mm (photo + frame)
                </div>
                <div>
                  <Label className="mb-1.5 block">Photo tools</Label>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    disabled={!sourceImg || calibrationMode || !hasActiveProfile}
                    onClick={() => void flipSourceHorizontal()}
                  >
                    Flip horizontal
                  </Button>
                  <p className="mt-1 text-[10px] text-[var(--color-fog)]">
                    Useful for window art viewed from the reverse side.
                  </p>
                </div>
              </div>
            </section>
            </>
          ) : (
            <>
              {calibrationMode ? (
                <section className="rounded-xl border border-[var(--color-signal)]/40 bg-[var(--color-slate-panel)]/90 p-3">
                  <Label className="mb-2 block">Corrected colors</Label>
                  <p className="mb-2 text-xs text-[var(--color-fog)]">
                    Edit live — the recalibration preview updates instantly.
                    Only the look changes; stacks stay fixed.
                  </p>
                  {(calWorking || showCalUpdateUi) && (
                    <div className="mb-2">
                      <div className="mb-1 flex justify-between text-[10px] text-[var(--color-mist)]">
                        <span>
                          {calWorking
                            ? calBarLabel
                            : 'Updating corrected preview…'}
                        </span>
                        <span>
                          {calBarPct == null
                            ? '…'
                            : `${Math.round(calBarPct * 100)}%`}
                        </span>
                      </div>
                      <div className="h-1 overflow-hidden rounded-full bg-[var(--color-slate-line)]">
                        {calBarPct == null ? (
                          <div className="cal-indeterminate h-full w-1/3 rounded-full bg-[var(--color-signal)]" />
                        ) : (
                          <div
                            className="h-full bg-[var(--color-signal)] transition-all"
                            style={{
                              width: `${Math.round(calBarPct * 100)}%`,
                            }}
                          />
                        )}
                      </div>
                    </div>
                  )}
                  <FilamentColorEditor
                    idPrefix="corrected"
                    filaments={correctedFilaments}
                    editingId={editingCorrected}
                    onEditingIdChange={setEditingCorrected}
                    onUpdate={updateCorrectedFilament}
                  />
                </section>
              ) : (
                <section className="rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)]/90 p-3">
                  <Label className="mb-2 block">Tune filaments</Label>
                  <p className="mb-2 text-xs text-[var(--color-fog)]">
                    {hasActiveProfile
                      ? 'Fine-tune the loaded profile colors. For print matching, use Recalibration after the color wheel.'
                      : 'Create or load a profile to edit filament colors.'}
                  </p>
                  {hasActiveProfile ? (
                    <FilamentColorEditor
                      idPrefix="main"
                      filaments={filaments}
                      editingId={editingFilament}
                      onEditingIdChange={setEditingFilament}
                      onUpdate={updateFilament}
                    />
                  ) : (
                    <p className="text-xs text-[var(--color-warn)]">
                      No profile loaded.
                    </p>
                  )}
                </section>
              )}
            </>
          )}
        </aside>
      </main>

      <footer className="mt-6 border-t border-[var(--color-slate-line)]/80 px-5 py-4 text-xs text-[var(--color-fog)]">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2">
          <p>Free to use · Photos are processed in your browser and never uploaded.</p>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => setSuggesting(true)}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--color-yellow-filament)] hover:underline"
            >
              <Lightbulb className="h-4 w-4" />
              Suggest a feature
            </button>
            {BUY_ME_A_COFFEE_URL.trim() && (
              <a
                href={BUY_ME_A_COFFEE_URL.trim()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#ff5fae] hover:underline"
              >
                <Coffee className="h-4 w-4" />
                Buy me a coffee
              </a>
            )}
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--color-mist)] hover:text-[var(--color-signal)] hover:underline"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>

      <SuggestionDialog open={suggesting} onDismiss={() => setSuggesting(false)} />

      <DownloadDialog
        open={downloadOpen}
        exporting={exporting}
        layerHeightMm={layerHeightMm}
        objects={meshes.map((m) => ({
          name: m.name,
          filament: m.filament,
          color: filamentDisplayColor(filaments[m.filament]),
        }))}
        onDownload={(choice) => void onExport(choice)}
        onDismiss={() => setDownloadOpen(false)}
      />

      <InstructionsDialog
        open={showInstructions}
        onDismiss={() => setShowInstructions(false)}
      />

      <ProfileCreateDialog
        open={creatingProfile}
        onDismiss={() => setCreatingProfile(false)}
        onComplete={(args) => {
          void finishCreateProfile(args)
        }}
      />
    </div>
  )
}
