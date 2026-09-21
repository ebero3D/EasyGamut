import {
  DEFAULT_FILAMENTS,
  FILAMENT_IDS,
  MIX_FILAMENT_IDS,
  type FilamentId,
  type FilamentProfile,
} from './color/filaments'
import {
  DEFAULT_FIRST_LAYER,
  type FirstLayerSettings,
} from './color/firstLayer'

export const LAYERS_PER_PATTERN = 5
export const MIN_PATTERN_REPEATS = 1
export const MAX_PATTERN_REPEATS = 6
export const DEFAULT_PATTERN_REPEATS = 2

export interface AppSettings {
  filaments: Record<FilamentId, FilamentProfile>
  firstLayer: FirstLayerSettings
  /** Square color pixel / cell size in mm */
  pixelSizeMm: number
  /** Height of one print layer in mm */
  layerHeightMm: number
  patternRepeats: number
  whiteBackingLayers: number
  borderWidthMm: number
  borderRadiusMm: number
}

export const DEFAULT_SETTINGS: AppSettings = {
  filaments: structuredClone(DEFAULT_FILAMENTS),
  firstLayer: structuredClone(DEFAULT_FIRST_LAYER),
  pixelSizeMm: 1,
  layerHeightMm: 0.12,
  patternRepeats: DEFAULT_PATTERN_REPEATS,
  whiteBackingLayers: 2,
  borderWidthMm: 1.2,
  borderRadiusMm: 3,
}

const STORAGE_KEY = 'chromasheet.settings.v3'

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n))
}

function sanitizeFilaments(
  raw: unknown,
): Record<FilamentId, FilamentProfile> {
  const out = structuredClone(DEFAULT_FILAMENTS)
  if (!raw || typeof raw !== 'object') return out
  const obj = raw as Record<string, Partial<FilamentProfile>>
  for (const id of FILAMENT_IDS) {
    const f = obj[id]
    if (!f) continue
    out[id] = {
      ...out[id],
      rgb: {
        r: clamp(Number(f.rgb?.r ?? out[id].rgb.r), 0, 255),
        g: clamp(Number(f.rgb?.g ?? out[id].rgb.g), 0, 255),
        b: clamp(Number(f.rgb?.b ?? out[id].rgb.b), 0, 255),
      },
      transmission: clamp(
        Number(f.transmission ?? out[id].transmission),
        0.01,
        0.99,
      ),
      allowOnFirstLayer:
        typeof f.allowOnFirstLayer === 'boolean'
          ? f.allowOnFirstLayer
          : out[id].allowOnFirstLayer,
    }
  }
  return out
}

function sanitizeFirstLayer(raw: unknown): FirstLayerSettings {
  const base = structuredClone(DEFAULT_FIRST_LAYER)
  if (!raw || typeof raw !== 'object') return base
  const obj = raw as Partial<FirstLayerSettings>
  const policy = obj.policy === 'fixed' ? 'fixed' : 'closest'
  const order = Array.isArray(obj.priorityOrder)
    ? obj.priorityOrder.filter((id: unknown): id is FilamentId =>
        MIX_FILAMENT_IDS.includes(id as FilamentId),
      )
    : []
  const priorityOrder =
    order.length === MIX_FILAMENT_IDS.length
      ? order
      : [
          ...order,
          ...MIX_FILAMENT_IDS.filter((id: FilamentId) => !order.includes(id)),
        ]
  return { policy, priorityOrder }
}

export function mixLayersFromRepeats(repeats: number): number {
  return (
    clamp(Math.round(repeats), MIN_PATTERN_REPEATS, MAX_PATTERN_REPEATS) *
    LAYERS_PER_PATTERN
  )
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return structuredClone(DEFAULT_SETTINGS)
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    return {
      filaments: sanitizeFilaments(parsed.filaments),
      firstLayer: sanitizeFirstLayer(parsed.firstLayer),
      pixelSizeMm: clamp(
        Number(
          parsed.pixelSizeMm ??
            (parsed as { nozzleMm?: number }).nozzleMm ??
            1,
        ),
        0.2,
        5,
      ),
      layerHeightMm: clamp(
        Number(
          parsed.layerHeightMm ??
            // Migrate old total thickness ≈ 1.5 over ~12 layers
            ((parsed as { thicknessMm?: number }).thicknessMm != null
              ? Number((parsed as { thicknessMm?: number }).thicknessMm) / 12
              : 0.12),
        ),
        0.04,
        0.4,
      ),
      patternRepeats: clamp(
        Math.round(Number(parsed.patternRepeats ?? DEFAULT_PATTERN_REPEATS)),
        MIN_PATTERN_REPEATS,
        MAX_PATTERN_REPEATS,
      ),
      whiteBackingLayers: clamp(
        Math.round(Number(parsed.whiteBackingLayers ?? 2)),
        1,
        4,
      ),
      borderWidthMm: clamp(Number(parsed.borderWidthMm ?? 1.2), 0.4, 8),
      borderRadiusMm: clamp(Number(parsed.borderRadiusMm ?? 3), 0, 40),
    }
  } catch {
    return structuredClone(DEFAULT_SETTINGS)
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
}

export function clearSettings(): void {
  localStorage.removeItem(STORAGE_KEY)
}
