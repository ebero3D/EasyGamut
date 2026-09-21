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
   * When false (default), ignore the physical white backing layers and only
   * evaluate the CMYBW mix stack — used for Expected output.
   * When true, place an opaque white reflector behind the mix (print-like).
   */
  includeBackingReflector?: boolean
}

/**
 * Predict appearance of a CMYBW mix stack.
 * White filament inside `stack` mixes normally. The separate top white
 * backing layers are not part of `stack` and are ignored unless
 * `includeBackingReflector` is true.
 */
export function predictStackColor(
  stack: FilamentId[],
  filaments: Record<FilamentId, FilamentProfile>,
  whiteBackingLayersOrOpts: number | PredictOptions = {},
): Rgb {
  // Back-compat: old callers passed whiteBackingLayers as a number
  const opts: PredictOptions =
    typeof whiteBackingLayersOrOpts === 'number'
      ? { includeBackingReflector: whiteBackingLayersOrOpts > 0 }
      : whiteBackingLayersOrOpts

  // Expected output: no backing influence — start from black, mix only
  // With reflector: opaque white behind the translucent mix
  let lin: [number, number, number] = opts.includeBackingReflector
    ? rgbToLinear(filaments.white.rgb)
    : [0, 0, 0]

  for (let i = stack.length - 1; i >= 0; i--) {
    const f = filaments[stack[i]]
    const t = Math.min(0.95, Math.max(0.02, f.transmission))
    const fl = rgbToLinear(f.rgb)
    lin = [
      lin[0] * t + fl[0] * (1 - t),
      lin[1] * t + fl[1] * (1 - t),
      lin[2] * t + fl[2] * (1 - t),
    ]
  }

  return linearToRgb(lin)
}
