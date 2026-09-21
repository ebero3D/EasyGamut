import type { FilamentId, FilamentProfile, Rgb } from './filaments'

function srgbToLinear(c: number): number {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

function linearToSrgb(c: number): number {
  const v = Math.min(1, Math.max(0, c))
  const s = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055
  return Math.round(Math.min(255, Math.max(0, s * 255)))
}

export function rgbToLinear(rgb: Rgb): [number, number, number] {
  return [srgbToLinear(rgb.r), srgbToLinear(rgb.g), srgbToLinear(rgb.b)]
}

export function linearToRgb(lin: [number, number, number]): Rgb {
  return {
    r: linearToSrgb(lin[0]),
    g: linearToSrgb(lin[1]),
    b: linearToSrgb(lin[2]),
  }
}

/** CIE Lab for ΔE */
export function rgbToLab(rgb: Rgb): [number, number, number] {
  let [r, g, b] = rgbToLinear(rgb)
  let x = r * 0.4124564 + g * 0.3575761 + b * 0.1804375
  let y = r * 0.2126729 + g * 0.7151522 + b * 0.072175
  let z = r * 0.0193339 + g * 0.119192 + b * 0.9503041
  x /= 0.95047
  y /= 1
  z /= 1.08883
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const fx = f(x)
  const fy = f(y)
  const fz = f(z)
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

export function deltaE(a: Rgb, b: Rgb): number {
  const [L1, a1, b1] = rgbToLab(a)
  const [L2, a2, b2] = rgbToLab(b)
  return Math.hypot(L1 - L2, a1 - a2, b1 - b2)
}

export interface PredictOptions {
  /**
   * Kept for callers. The visualizer mix is the pigment blend itself;
   * backing sheets are not composited into the color.
   */
  includeBackingReflector?: boolean
}

function clamp01(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

function roundChannel(n: number): number {
  return Math.round(clamp01(n, 0, 255))
}

/**
 * Subtractive CMYKW mix for the visualizer.
 *
 * Each filament is a pigment. The mix is the transmission-weighted geometric
 * mean of those pigments, which is how overlapping filters combine:
 * cyan + yellow → green, cyan + magenta → blue, magenta + yellow → red.
 * Black darkens every channel. White lightens the mix toward white.
 * Layer order does not matter. Repeating one pigment does not crush it to black.
 *
 * The separate white backing sheets are not part of `stack`. They are not
 * blended in here — this is the color of the mix itself.
 */
export function predictStackColor(
  stack: FilamentId[],
  filaments: Record<FilamentId, FilamentProfile>,
  whiteBackingLayersOrOpts: number | PredictOptions = {},
): Rgb {
  void whiteBackingLayersOrOpts
  const MIN = 1
  let pigmentW = 0
  const log: [number, number, number] = [0, 0, 0]
  let whiteW = 0
  const pigments = new Set<FilamentId>()

  for (const id of stack) {
    const filament = filaments[id]
    if (!filament) continue
    const transmission = clamp01(filament.transmission, 0.02, 0.98)
    const weight = Math.max(0.04, 1 - transmission)
    if (id === 'white') {
      whiteW += weight
      continue
    }
    pigments.add(id)
    pigmentW += weight
    const rgb = [filament.rgb.r, filament.rgb.g, filament.rgb.b]
    for (let c = 0; c < 3; c++) {
      log[c] += weight * Math.log(Math.max(MIN, rgb[c]))
    }
  }

  const whiteRgb = filaments.white?.rgb ?? { r: 255, g: 255, b: 250 }
  let rgb: [number, number, number]

  if (pigmentW <= 0) {
    // White-only stacks: transmission controls opacity over the dark void
    // used by Expected / calibration preview (no backlight). Opaque white
    // stays bright; clearer white lets the dark background show through.
    if (whiteW <= 0) {
      rgb = [0, 0, 0]
    } else {
      const opacity = Math.min(1, whiteW / (whiteW + 0.28))
      rgb = [
        whiteRgb.r * opacity,
        whiteRgb.g * opacity,
        whiteRgb.b * opacity,
      ]
    }
  } else if (pigments.size === 1 && whiteW === 0) {
    const only = filaments[[...pigments][0]].rgb
    rgb = [only.r, only.g, only.b]
  } else {
    rgb = [
      Math.exp(log[0] / pigmentW),
      Math.exp(log[1] / pigmentW),
      Math.exp(log[2] / pigmentW),
    ]
  }

  if (whiteW > 0 && pigmentW > 0) {
    // Stronger whitening response so transmission tweaks are visible.
    const t = Math.min(0.92, (whiteW * 1.35) / (whiteW * 1.35 + pigmentW))
    rgb = [
      rgb[0] * (1 - t) + whiteRgb.r * t,
      rgb[1] * (1 - t) + whiteRgb.g * t,
      rgb[2] * (1 - t) + whiteRgb.b * t,
    ]
  }

  return { r: roundChannel(rgb[0]), g: roundChannel(rgb[1]), b: roundChannel(rgb[2]) }
}
