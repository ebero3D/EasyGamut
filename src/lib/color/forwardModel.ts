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

/** Soft-saturate ink density so extra layers deepen without instantly crushing. */
function softDensity(d: number, scale = 1.15): number {
  if (d <= 0) return 0
  return 1 - Math.exp(-d * scale)
}

/**
 * Subtractive CMYKW mix for the visualizer / solver.
 *
 * Cyan absorbs red, magenta absorbs green, yellow absorbs blue (classic CMYK).
 * Black absorbs all channels. White lightens by blending toward white filament
 * in proportion to white vs pigment density (smooth pastel ladder).
 * Layer order does not matter — only counts.
 *
 * Mono-pigment stacks (no white) return that filament’s calibrated RGB so
 * Expected swatches match the tuned colors exactly.
 */
export function predictStackColor(
  stack: FilamentId[],
  filaments: Record<FilamentId, FilamentProfile>,
  whiteBackingLayersOrOpts: number | PredictOptions = {},
): Rgb {
  void whiteBackingLayersOrOpts

  let cDens = 0
  let mDens = 0
  let yDens = 0
  let kDens = 0
  let wDens = 0
  const pigmentIds = new Set<FilamentId>()

  for (const id of stack) {
    const filament = filaments[id]
    if (!filament) continue
    const transmission = clamp01(filament.transmission, 0.02, 0.98)
    const dens = Math.max(0.05, 1 - transmission)
    if (id === 'white') {
      wDens += dens
      continue
    }
    pigmentIds.add(id)
    if (id === 'cyan') cDens += dens
    else if (id === 'magenta') mDens += dens
    else if (id === 'yellow') yDens += dens
    else if (id === 'black') kDens += dens
  }

  const whiteRgb = filaments.white?.rgb ?? { r: 255, g: 255, b: 250 }
  const pigmentDens = cDens + mDens + yDens + kDens

  // White-only (or empty) stacks — Expected shows the mix itself.
  if (pigmentIds.size === 0) {
    if (wDens <= 0) return { r: 0, g: 0, b: 0 }
    return { r: whiteRgb.r, g: whiteRgb.g, b: whiteRgb.b }
  }

  // Exact filament color for a single pigment with no white
  if (pigmentIds.size === 1 && wDens <= 0) {
    const only = filaments[[...pigmentIds][0]].rgb
    return { r: only.r, g: only.g, b: only.b }
  }

  /**
   * Fraction of the mix that is white, by density. Using a gentle curve so
   * 1 pigment + many whites stays a visible pastel (not nearly pure white).
   * wash^0.85 keeps mid mixes chromatic; never snaps to white until pigment → 0.
   */
  const whiteFraction =
    wDens <= 0
      ? 0
      : Math.pow(wDens / (wDens + pigmentDens + 1e-9), 0.85)

  // Single pigment + white: smooth tint ladder (pastel → full color)
  if (pigmentIds.size === 1) {
    const only = filaments[[...pigmentIds][0]].rgb
    return {
      r: roundChannel(only.r * (1 - whiteFraction) + whiteRgb.r * whiteFraction),
      g: roundChannel(only.g * (1 - whiteFraction) + whiteRgb.g * whiteFraction),
      b: roundChannel(only.b * (1 - whiteFraction) + whiteRgb.b * whiteFraction),
    }
  }

  // Multi-pigment: build CMYK from inks only, then lean toward white.
  const C = softDensity(cDens)
  const M = softDensity(mDens)
  const Y = softDensity(yDens)
  const K = softDensity(kDens * 1.2)

  let r = (1 - C) * (1 - K)
  let g = (1 - M) * (1 - K)
  let b = (1 - Y) * (1 - K)

  // Light brand tint from CMY filament RGBs
  let tw = 0
  let tr = 0
  let tg = 0
  let tb = 0
  for (const id of pigmentIds) {
    if (id === 'black') continue
    const f = filaments[id]
    const wt = Math.max(0.04, 1 - clamp01(f.transmission, 0.02, 0.98))
    tw += wt
    tr += wt * (f.rgb.r / 255)
    tg += wt * (f.rgb.g / 255)
    tb += wt * (f.rgb.b / 255)
  }
  if (tw > 0) {
    const tint = 0.22
    const fr = tr / tw
    const fg = tg / tw
    const fb = tb / tw
    r = r * (1 - tint) + r * fr * tint + (1 - r) * fr * tint * 0.15
    g = g * (1 - tint) + g * fg * tint + (1 - g) * fg * tint * 0.15
    b = b * (1 - tint) + b * fb * tint + (1 - b) * fb * tint * 0.15
    r = clamp01(r, 0, 1)
    g = clamp01(g, 0, 1)
    b = clamp01(b, 0, 1)
  }

  if (whiteFraction > 0) {
    const wr = whiteRgb.r / 255
    const wg = whiteRgb.g / 255
    const wb = whiteRgb.b / 255
    r = r * (1 - whiteFraction) + wr * whiteFraction
    g = g * (1 - whiteFraction) + wg * whiteFraction
    b = b * (1 - whiteFraction) + wb * whiteFraction
  }

  return {
    r: roundChannel(r * 255),
    g: roundChannel(g * 255),
    b: roundChannel(b * 255),
  }
}
