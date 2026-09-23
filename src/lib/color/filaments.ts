export type FilamentId = 'cyan' | 'magenta' | 'yellow' | 'black' | 'white'

export interface Rgb {
  r: number
  g: number
  b: number
}

export interface FilamentProfile {
  id: FilamentId
  name: string
  /** Display / print appearance RGB 0–255 */
  rgb: Rgb
  /**
   * Transmission through one layer (0 = opaque, 1 = fully clear).
   * Lower = stronger color contribution per layer.
   */
  transmission: number
  /** Whether this filament may be placed on the first (bottom) layer */
  allowOnFirstLayer: boolean
}

export const FILAMENT_IDS: FilamentId[] = [
  'cyan',
  'magenta',
  'yellow',
  'black',
  'white',
]

/** Filaments allowed in color-mix layers (all CMYBW). Backing is separate. */
export const MIX_FILAMENT_IDS: FilamentId[] = [
  'cyan',
  'magenta',
  'yellow',
  'black',
  'white',
]

export type BackingColor = 'black' | 'white'

export const DEFAULT_FILAMENTS: Record<FilamentId, FilamentProfile> = {
  cyan: {
    id: 'cyan',
    name: 'Cyan',
    rgb: { r: 0, g: 180, b: 210 },
    transmission: 0.42,
    allowOnFirstLayer: true,
  },
  magenta: {
    id: 'magenta',
    name: 'Magenta',
    rgb: { r: 210, g: 20, b: 120 },
    transmission: 0.4,
    allowOnFirstLayer: true,
  },
  yellow: {
    id: 'yellow',
    name: 'Yellow',
    rgb: { r: 235, g: 210, b: 40 },
    transmission: 0.48,
    allowOnFirstLayer: true,
  },
  black: {
    id: 'black',
    name: 'Black',
    rgb: { r: 25, g: 25, b: 28 },
    transmission: 0.12,
    allowOnFirstLayer: true,
  },
  white: {
    id: 'white',
    name: 'White',
    rgb: { r: 245, g: 247, b: 250 },
    transmission: 0.55,
    allowOnFirstLayer: true,
  },
}

/** Default back-panel layer count (exact; no opacity conversion). */
export const DEFAULT_BACKING_LAYERS = 1
export const MIN_BACKING_LAYERS = 1
export const MAX_BACKING_LAYERS = 12
export const DEFAULT_BACKING_COLOR: BackingColor = 'black'

/** @deprecated Prefer DEFAULT_BACKING_LAYERS. */
export const DEFAULT_BLACK_BACKING_LAYERS = DEFAULT_BACKING_LAYERS

export function filamentDisplayColor(f: FilamentProfile): string {
  return `rgb(${f.rgb.r}, ${f.rgb.g}, ${f.rgb.b})`
}
