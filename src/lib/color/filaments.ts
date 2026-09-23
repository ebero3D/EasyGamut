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

/** Filaments allowed in color-mix layers (all CMYBW). Black backing is separate. */
export const MIX_FILAMENT_IDS: FilamentId[] = [
  'cyan',
  'magenta',
  'yellow',
  'black',
  'white',
]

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

/**
 * How many black backing layers match the opacity of `whiteLayers` of white.
 * Uses 1 − T^n so light blocked by stacked translucent sheets is comparable.
 * With stock transmissions, 4× white ≈ 1× black.
 */
export function equivalentBlackBackingLayers(
  whiteLayers: number,
  whiteTransmission: number = DEFAULT_FILAMENTS.white.transmission,
  blackTransmission: number = DEFAULT_FILAMENTS.black.transmission,
): number {
  const n = Math.max(0, whiteLayers)
  if (n === 0) return 0
  const tw = Math.min(0.99, Math.max(0.01, whiteTransmission))
  const tb = Math.min(0.99, Math.max(0.01, blackTransmission))
  const k = (n * Math.log(tw)) / Math.log(tb)
  return Math.max(1, Math.round(k))
}

/** Default back panel: opacity-matched to 4 layers of stock white. */
export const DEFAULT_BLACK_BACKING_LAYERS = equivalentBlackBackingLayers(4)

export function filamentDisplayColor(f: FilamentProfile): string {
  return `rgb(${f.rgb.r}, ${f.rgb.g}, ${f.rgb.b})`
}
