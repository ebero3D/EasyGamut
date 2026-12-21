import {
  DEFAULT_BACKING_COLOR,
  DEFAULT_BACKING_LAYERS,
  DEFAULT_FILAMENTS,
  FILAMENT_IDS,
  MAX_BACKING_LAYERS,
  MIN_BACKING_LAYERS,
  MIX_FILAMENT_IDS,
  type BackingColor,
  type FilamentId,
  type FilamentProfile,
} from './color/filaments'
import {
  DEFAULT_FIRST_LAYER,
  type FirstLayerSettings,
} from './color/firstLayer'
import { MIN_PRINTABLE_FEATURE_MM } from './image/loadImage'
import {
  DEFAULT_MAX_COLORS,
  MAX_MAX_COLORS,
  MIN_MAX_COLORS,
} from './image/quantize'

/** @deprecated Old repeat-based UI; kept for reading legacy profile cards. */
export const LAYERS_PER_PATTERN = 5
/** @deprecated */
export const MIN_PATTERN_REPEATS = 1
/** @deprecated */
export const MAX_PATTERN_REPEATS = 6
/** @deprecated */
export const DEFAULT_PATTERN_REPEATS = 2

export const MIN_MIX_LAYERS = 1
export const MAX_MIX_LAYERS = 40
export const DEFAULT_MIX_LAYERS = 10

export const MIN_COLOR_PIECE_MM = 0.2
export const MAX_COLOR_PIECE_MM = 2
export const DEFAULT_COLOR_PIECE_MM = MIN_PRINTABLE_FEATURE_MM

/** SVG outline smoothing in vectorize mode (0 = stairs, 1 = default, 3 = heavy). */
export const MIN_SVG_SMOOTH = 0
export const MAX_SVG_SMOOTH = 3
export const DEFAULT_SVG_SMOOTH = 1

/** Lift photo targets toward white before solve (0–40%). */
export const MIN_PRINT_BRIGHTNESS = 0
export const MAX_PRINT_BRIGHTNESS = 40
export const DEFAULT_PRINT_BRIGHTNESS = 0

export {
  MIN_BACKING_LAYERS,
  MAX_BACKING_LAYERS,
  DEFAULT_BACKING_LAYERS,
  DEFAULT_BACKING_COLOR,
  MIN_MAX_COLORS,
  MAX_MAX_COLORS,
  DEFAULT_MAX_COLORS,
}
export type { BackingColor }

export interface AppSettings {
  filaments: Record<FilamentId, FilamentProfile>
  firstLayer: FirstLayerSettings
  /** Square color pixel / cell size in mm */
  pixelSizeMm: number
  /** Height of one print layer in mm */
  layerHeightMm: number
  /** Number of CMYBW mix layers (free mix; any counts summing to this). */
  mixLayers: number
  /** Filament used for the opaque back-panel layers on top of the color mix. */
  backingColor: BackingColor
  /**
   * Exact number of back-panel layers on top of the color mix.
   * Typed value is used as-is (no opacity conversion).
   */
  backingLayers: number
  /** Outward frame thickness beyond the photo edges. */
  borderWidthMm: number
  /** Outer corner radius cut into the frame silhouette. */
  borderRadiusMm: number
  /**
   * Smallest color island kept after solve (mm). Specks at or below this
   * are merged into neighbors; also floors printable sampling density.
   */
  minColorPieceMm: number
  /**
   * Cap unique colors and enable vector-region mode (0 = pixel/dither mode).
   * Posterizes, merges solid shapes, and outline-meshes for sharper edges.
   */
  maxColors: number
  /**
   * How strongly SVG outlines are smoothed in vectorize mode.
   * 0 keeps stair-step edges; 1 is the default curve; up to 3 is heavy round-off.
   */
  svgSmoothFactor: number
  /**
   * Lift solve targets toward white (0–40%). Use when prints look darker than
   * Expected — common with a black back panel under room lighting.
   */
  printBrightness: number
}

export const DEFAULT_SETTINGS: AppSettings = {
  filaments: structuredClone(DEFAULT_FILAMENTS),
  firstLayer: structuredClone(DEFAULT_FIRST_LAYER),
  pixelSizeMm: 1,
  layerHeightMm: 0.12,
  mixLayers: DEFAULT_MIX_LAYERS,
  backingColor: DEFAULT_BACKING_COLOR,
  backingLayers: DEFAULT_BACKING_LAYERS,
  borderWidthMm: 3,
  borderRadiusMm: 2,
  minColorPieceMm: DEFAULT_COLOR_PIECE_MM,
  maxColors: DEFAULT_MAX_COLORS,
  svgSmoothFactor: DEFAULT_SVG_SMOOTH,
  printBrightness: DEFAULT_PRINT_BRIGHTNESS,
}


const STORAGE_KEY = 'easygamut.settings.v3'
/** Last uploaded/applied profile card (settings + name). */
const PROFILE_STORAGE_KEY = 'easygamut.profile.v3'
/** Previous product keys, read once so a rename does not drop saved settings. */
const LEGACY_STORAGE_KEY = 'chromasheet.settings.v3'
const LEGACY_PROFILE_STORAGE_KEY = 'chromasheet.profile.v3'

function getDesktop(): EasyGamutDesktop | undefined {
  if (typeof window === 'undefined') return undefined
  return window.easygamutDesktop
}

/** True when running inside the Electron desktop shell. */
export function isDesktopApp(): boolean {
  return getDesktop()?.isDesktop === true
}

/**
 * Display name for an uploaded profile file.
 * Uses the file name stem (drops `.easygamut.json` / `.chromasheet.json` / `.json`)
 * so the Profile field matches the version you picked in the file picker.
 */
export function profileNameFromFileName(fileName: string): string {
  let name =
    fileName
      .trim()
      .split(/[/\\]/)
      .pop()
      ?.trim() || fileName.trim()
  const lower = name.toLowerCase()
  if (lower.endsWith('.easygamut.json')) {
    name = name.slice(0, -'.easygamut.json'.length)
  } else if (lower.endsWith('.chromasheet.json')) {
    name = name.slice(0, -'.chromasheet.json'.length)
  } else if (lower.endsWith('.json')) {
    name = name.slice(0, -'.json'.length)
  }
  return name.trim() || 'Uploaded profile'
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n))
}

function cardFromRaw(raw: string): SettingsProfileCard | null {
  try {
    const parsed = JSON.parse(raw) as unknown
    const { settings, name } = parseProfileCard(parsed)
    const obj =
      parsed && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : {}
    return {
      kind: PROFILE_KIND,
      version: PROFILE_VERSION,
      name,
      exportedAt:
        typeof obj.exportedAt === 'string'
          ? obj.exportedAt
          : new Date().toISOString(),
      settings,
    }
  } catch {
    return null
  }
}

function saveLocalProfile(card: SettingsProfileCard): void {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, profileCardToJson(card))
    // Keep legacy key in sync so older code paths still see settings.
    localStorage.setItem(STORAGE_KEY, JSON.stringify(card.settings))
  } catch {
    /* quota / private mode */
  }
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

/** @deprecated Prefer storing mixLayers directly. */
export function mixLayersFromRepeats(repeats: number): number {
  return (
    clamp(Math.round(repeats), MIN_PATTERN_REPEATS, MAX_PATTERN_REPEATS) *
    LAYERS_PER_PATTERN
  )
}

export const PROFILE_KIND = 'easygamut.profile' as const
export const PROFILE_VERSION = 3

export interface SettingsProfileCard {
  kind: typeof PROFILE_KIND
  version: number
  name: string
  exportedAt: string
  settings: AppSettings
}

/** Human-readable list of what a profile card stores. */
export const PROFILE_CONTENTS_HINT =
  'Filament colors & transmission, layer height, mix layers, back panel, frame, min color piece, max colors, edge smooth, print brightness, and related print settings.'

function resolveMixLayers(parsed: Record<string, unknown>): number {
  if (parsed.mixLayers != null && Number.isFinite(Number(parsed.mixLayers))) {
    return clamp(Math.round(Number(parsed.mixLayers)), MIN_MIX_LAYERS, MAX_MIX_LAYERS)
  }
  // Legacy profile cards stored pattern repeats of a 5-layer motif.
  if (
    parsed.patternRepeats != null &&
    Number.isFinite(Number(parsed.patternRepeats))
  ) {
    return clamp(
      mixLayersFromRepeats(Number(parsed.patternRepeats)),
      MIN_MIX_LAYERS,
      MAX_MIX_LAYERS,
    )
  }
  return DEFAULT_MIX_LAYERS
}

/** Parse any stored / uploaded settings blob into a safe AppSettings. */
export function parseAppSettings(raw: unknown): AppSettings {
  const parsed =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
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
          ((parsed as { thicknessMm?: number }).thicknessMm != null
            ? Number((parsed as { thicknessMm?: number }).thicknessMm) / 12
            : 0.12),
      ),
      0.04,
      0.4,
    ),
    mixLayers: resolveMixLayers(parsed),
    backingColor: (() => {
      const rawColor = parsed.backingColor
      if (rawColor === 'white' || rawColor === 'black') return rawColor
      // Legacy: only whiteBackingLayers present → white back.
      if (
        parsed.blackBackingLayers == null &&
        parsed.whiteBackingLayers != null &&
        Number.isFinite(Number(parsed.whiteBackingLayers))
      ) {
        return 'white'
      }
      return DEFAULT_BACKING_COLOR
    })(),
    backingLayers: (() => {
      if (
        parsed.backingLayers != null &&
        Number.isFinite(Number(parsed.backingLayers))
      ) {
        return clamp(
          Math.round(Number(parsed.backingLayers)),
          MIN_BACKING_LAYERS,
          MAX_BACKING_LAYERS,
        )
      }
      // Legacy exact counts — use the number as typed (no opacity conversion).
      if (
        parsed.blackBackingLayers != null &&
        Number.isFinite(Number(parsed.blackBackingLayers))
      ) {
        return clamp(
          Math.round(Number(parsed.blackBackingLayers)),
          MIN_BACKING_LAYERS,
          MAX_BACKING_LAYERS,
        )
      }
      if (
        parsed.whiteBackingLayers != null &&
        Number.isFinite(Number(parsed.whiteBackingLayers))
      ) {
        return clamp(
          Math.round(Number(parsed.whiteBackingLayers)),
          MIN_BACKING_LAYERS,
          MAX_BACKING_LAYERS,
        )
      }
      return DEFAULT_BACKING_LAYERS
    })(),
    borderWidthMm: clamp(Number(parsed.borderWidthMm ?? 3), 0, 12),
    borderRadiusMm: clamp(Number(parsed.borderRadiusMm ?? 2), 0, 40),
    minColorPieceMm: clamp(
      Number(parsed.minColorPieceMm ?? DEFAULT_COLOR_PIECE_MM),
      MIN_COLOR_PIECE_MM,
      MAX_COLOR_PIECE_MM,
    ),
    maxColors: clamp(
      Math.round(Number(parsed.maxColors ?? DEFAULT_MAX_COLORS)),
      MIN_MAX_COLORS,
      MAX_MAX_COLORS,
    ),
    svgSmoothFactor: clamp(
      Number(parsed.svgSmoothFactor ?? DEFAULT_SVG_SMOOTH),
      MIN_SVG_SMOOTH,
      MAX_SVG_SMOOTH,
    ),
    printBrightness: clamp(
      Math.round(Number(parsed.printBrightness ?? DEFAULT_PRINT_BRIGHTNESS)),
      MIN_PRINT_BRIGHTNESS,
      MAX_PRINT_BRIGHTNESS,
    ),
  }
}

function readStoredValue(key: string, legacyKey: string): string | null {
  const current = localStorage.getItem(key)
  if (current) return current
  const legacy = localStorage.getItem(legacyKey)
  if (!legacy) return null
  localStorage.setItem(key, legacy)
  return legacy
}

function loadFromLocalStorage(): SettingsProfileCard | null {
  try {
    const raw = readStoredValue(PROFILE_STORAGE_KEY, LEGACY_PROFILE_STORAGE_KEY)
    if (!raw) {
      // Migrate legacy bare-settings blob if present.
      const legacy = readStoredValue(STORAGE_KEY, LEGACY_STORAGE_KEY)
      if (!legacy) return null
      const parsed = JSON.parse(legacy) as unknown
      const settings = parseAppSettings(parsed)
      return {
        kind: PROFILE_KIND,
        version: PROFILE_VERSION,
        name: 'Saved profile',
        exportedAt: new Date().toISOString(),
        settings,
      }
    }
    return cardFromRaw(raw)
  } catch {
    return null
  }
}

/**
 * Last-loaded profile. On desktop, the userData file is the source of truth
 * (sync IPC) so portable builds restore correctly even when localStorage
 * does not survive relaunch.
 */
export function loadStoredProfile(): SettingsProfileCard | null {
  const desktop = getDesktop()
  if (desktop?.loadProfileSync) {
    try {
      const raw = desktop.loadProfileSync()
      if (raw) {
        const card = cardFromRaw(raw)
        if (card) {
          saveLocalProfile(card)
          return card
        }
      }
    } catch {
      /* fall through to localStorage */
    }
  }
  return loadFromLocalStorage()
}

/**
 * Prefer the desktop userData file when available; fall back to localStorage.
 * Call on app boot so the last loaded profile is restored.
 */
export async function loadStoredProfileAsync(): Promise<SettingsProfileCard | null> {
  const desktop = getDesktop()
  if (desktop) {
    try {
      const raw = desktop.loadProfileSync
        ? desktop.loadProfileSync()
        : await desktop.loadProfile()
      if (raw) {
        const card = cardFromRaw(raw)
        if (card) {
          saveLocalProfile(card)
          return card
        }
      }
    } catch {
      /* fall through */
    }
  }
  return loadFromLocalStorage()
}

/** Overwrite the app’s remembered profile (used after upload / apply). */
export function saveStoredProfile(card: SettingsProfileCard): void {
  saveLocalProfile(card)
  const desktop = getDesktop()
  if (!desktop) return
  const json = profileCardToJson(card)
  try {
    if (desktop.saveProfileSync) {
      desktop.saveProfileSync(json)
      return
    }
  } catch {
    /* try async */
  }
  void desktop.saveProfile(json)
}

export function loadSettings(): AppSettings {
  const stored = loadStoredProfile()
  if (stored) return structuredClone(stored.settings)
  return structuredClone(DEFAULT_SETTINGS)
}

export function buildProfileCard(
  settings: AppSettings,
  name?: string,
): SettingsProfileCard {
  const stamp = new Date()
  const label =
    name?.trim() ||
    `EasyGamut ${stamp.toISOString().slice(0, 10)} ${stamp
      .toTimeString()
      .slice(0, 5)}`
  return {
    kind: PROFILE_KIND,
    version: PROFILE_VERSION,
    name: label,
    exportedAt: stamp.toISOString(),
    settings: structuredClone(settings),
  }
}

export function profileCardToJson(card: SettingsProfileCard): string {
  return `${JSON.stringify(card, null, 2)}\n`
}

export function profileFileName(card: SettingsProfileCard): string {
  let base = card.name.trim()
  const lower = base.toLowerCase()
  if (lower.endsWith('.easygamut.json')) {
    base = base.slice(0, -'.easygamut.json'.length)
  } else if (lower.endsWith('.chromasheet.json')) {
    base = base.slice(0, -'.chromasheet.json'.length)
  } else if (lower.endsWith('.json')) {
    base = base.slice(0, -'.json'.length)
  }
  const safe = base
    .replace(/[^\w\-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
  return `${safe || 'easygamut-profile'}.easygamut.json`
}

export function parseProfileCard(raw: unknown): {
  settings: AppSettings
  name: string
} {
  if (!raw || typeof raw !== 'object') {
    throw new Error('That file is not a EasyGamut settings profile.')
  }
  const obj = raw as Record<string, unknown>
  // New profile cards wrap settings; also accept a bare AppSettings JSON.
  if (obj.kind === PROFILE_KIND || obj.settings) {
    const settings = parseAppSettings(obj.settings ?? obj)
    const name =
      typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : 'Uploaded profile'
    return { settings, name }
  }
  if (obj.filaments) {
    return {
      settings: parseAppSettings(obj),
      name: 'Uploaded profile',
    }
  }
  throw new Error('That file is not a EasyGamut settings profile.')
}

export async function readProfileFile(
  file: File,
): Promise<{ settings: AppSettings; name: string }> {
  const text = await file.text()
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('Could not read that file as JSON.')
  }
  const { settings } = parseProfileCard(parsed)
  // Always use the upload file name so the loaded version is obvious.
  return { settings, name: profileNameFromFileName(file.name) }
}

/** Persist current settings under the given profile name. */
export function saveSettings(settings: AppSettings, name?: string): void {
  const existing = loadStoredProfile()
  saveStoredProfile(
    buildProfileCard(settings, name?.trim() || existing?.name || 'Saved profile'),
  )
}

export function clearSettings(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
    localStorage.removeItem(PROFILE_STORAGE_KEY)
    localStorage.removeItem(LEGACY_STORAGE_KEY)
    localStorage.removeItem(LEGACY_PROFILE_STORAGE_KEY)
  } catch {
    /* ignore */
  }
  const desktop = getDesktop()
  if (!desktop) return
  try {
    if (desktop.clearProfileSync) {
      desktop.clearProfileSync()
      return
    }
  } catch {
    /* try async */
  }
  void desktop.clearProfile()
}
