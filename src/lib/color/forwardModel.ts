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

/** Inverse of rgbToLab (D65). */
export function labToRgb(L: number, a: number, b: number): Rgb {
  const fy = (L + 16) / 116
  const fx = a / 500 + fy
  const fz = fy - b / 200
  const fInv = (t: number) => {
    const t3 = t * t * t
    return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787
  }
  let x = fInv(fx) * 0.95047
  let y = fInv(fy)
  let z = fInv(fz) * 1.08883
  const r = x * 3.2404542 + y * -1.5371385 + z * -0.4985314
  const g = x * -0.969266 + y * 1.8760108 + z * 0.041556
  const bl = x * 0.0556434 + y * -0.2040259 + z * 1.0572252
  return linearToRgb([r, g, bl])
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
 * Beer–Lambert soft saturations: absorption grows with optical density, then
 * asymptotes. Scale tuned so mid count steps stay distinguishable.
 */
function softDensity(d: number, scale = 0.85): number {
  if (d <= 0) return 0
  return 1 - Math.exp(-d * scale)
}

/**
 * Reference stack depth for absorption strength. Fractions of the mix are
 * scaled to this so 1/5 cyan at 5 layers ≈ 2/10 cyan at 10 layers — more
 * layers add finer physical steps instead of washing sparse tints to white.
 */
const REF_STACK = 5

/**
 * Subtractive CMYKW mix — models translucent filament stacks for Expected /
 * solver so the preview matches what the printed cell stacks produce.
 *
 * Cyan absorbs red, magenta absorbs green, yellow absorbs blue.
 * Black absorbs all channels. White lightens toward white filament.
 * Appearance depends on layer fractions (counts / stack length).
 * Layer order does not matter — only counts (same as the mesh exporter).
 *
 * Pure single-pigment stacks land on that filament’s calibrated RGB.
 * Near-mono multi-pigment mixes are pulled toward the count-weighted filament
 * average so replacing 1 layer of a pure stack doesn’t invent a discontinuous
 * jump the printer cannot make.
 */
export function predictStackColor(
  stack: FilamentId[],
  filaments: Record<FilamentId, FilamentProfile>,
  backingLayersOrOpts: number | PredictOptions = {},
): Rgb {
  void backingLayersOrOpts

  const n = Math.max(1, stack.length)
  let cCount = 0
  let mCount = 0
  let yCount = 0
  let kCount = 0
  let wCount = 0

  for (const id of stack) {
    if (!filaments[id]) continue
    if (id === 'white') wCount++
    else if (id === 'cyan') cCount++
    else if (id === 'magenta') mCount++
    else if (id === 'yellow') yCount++
    else if (id === 'black') kCount++
  }

  const whiteRgb = filaments.white?.rgb ?? { r: 255, g: 255, b: 250 }
  const whiteT = clamp01(filaments.white?.transmission ?? 0.55, 0.02, 0.98)
  /** Opaque white scatters/lightens more; clear white contributes less per layer. */
  const whiteScatter = Math.max(0.12, 1 - whiteT)
  const pigmentCount = cCount + mCount + yCount + kCount
  const pigmentIds = new Set<FilamentId>()
  if (cCount) pigmentIds.add('cyan')
  if (mCount) pigmentIds.add('magenta')
  if (yCount) pigmentIds.add('yellow')
  if (kCount) pigmentIds.add('black')

  if (pigmentCount === 0) {
    if (wCount <= 0) return { r: 0, g: 0, b: 0 }
    return { r: whiteRgb.r, g: whiteRgb.g, b: whiteRgb.b }
  }

  // Single pigment (+ optional white): mix by optical weights so transmission
  // knobs matter — opaque black darkens stronger; opaque white lightens stronger.
  if (pigmentIds.size === 1) {
    const onlyId = [...pigmentIds][0]
    const only = filaments[onlyId].rgb
    const pT = clamp01(filaments[onlyId].transmission, 0.02, 0.98)
    const pAbsorb = Math.max(0.2, 1 - pT)
    const pW = pigmentCount * pAbsorb
    const wW = wCount * whiteScatter
    const whiteMix =
      wW <= 0 ? 0 : Math.pow(wW / (pW + wW), 0.9)
    return {
      r: roundChannel(only.r * (1 - whiteMix) + whiteRgb.r * whiteMix),
      g: roundChannel(only.g * (1 - whiteMix) + whiteRgb.g * whiteMix),
      b: roundChannel(only.b * (1 - whiteMix) + whiteRgb.b * whiteMix),
    }
  }

  const cFrac = cCount / n
  const mFrac = mCount / n
  const yFrac = yCount / n
  const kFrac = kCount / n

  const inkStrength = (id: FilamentId) => {
    const t = clamp01(filaments[id].transmission, 0.02, 0.98)
    return Math.max(0.35, 1 - t) * REF_STACK
  }

  const C = softDensity(cFrac * inkStrength('cyan'))
  const M = softDensity(mFrac * inkStrength('magenta'))
  const Y = softDensity(yFrac * inkStrength('yellow'))
  const K = softDensity(kFrac * inkStrength('black') * 1.15)

  let r = (1 - C) * (1 - K)
  let g = (1 - M) * (1 - K)
  let b = (1 - Y) * (1 - K)

  // Brand tint from CMY filament RGBs (calibrated appearance)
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

  // White lightening: count fraction scaled so default white transmission
  // (~0.55) matches prior strength; more opaque white lightens more, clear less.
  if (wCount > 0) {
    const countFrac = Math.pow(wCount / n, 0.9)
    const whiteFraction = Math.min(
      0.98,
      countFrac * (whiteScatter / 0.45),
    )
    const wr = whiteRgb.r / 255
    const wg = whiteRgb.g / 255
    const wb = whiteRgb.b / 255
    r = r * (1 - whiteFraction) + wr * whiteFraction
    g = g * (1 - whiteFraction) + wg * whiteFraction
    b = b * (1 - whiteFraction) + wb * whiteFraction
  }

  /**
   * Near-mono continuity: when one pigment dominates the stack, pull toward
   * the count-weighted filament RGB so a 10-yellow cell and a 9Y+1C cell
   * don’t invent a discontinuous jump. Both are real printable stacks; this
   * keeps their predicted appearance consistent with calibrated filament
   * colors at the mono end.
   */
  const dominance = Math.max(cCount, mCount, yCount, kCount) / pigmentCount
  if (dominance > 0.7) {
    let ar = 0
    let ag = 0
    let ab = 0
    const addWeighted = (id: FilamentId, count: number) => {
      if (count <= 0) return
      const f = filaments[id]
      ar += count * (f.rgb.r / 255)
      ag += count * (f.rgb.g / 255)
      ab += count * (f.rgb.b / 255)
    }
    addWeighted('cyan', cCount)
    addWeighted('magenta', mCount)
    addWeighted('yellow', yCount)
    addWeighted('black', kCount)
    if (wCount > 0) {
      ar += wCount * (whiteRgb.r / 255)
      ag += wCount * (whiteRgb.g / 255)
      ab += wCount * (whiteRgb.b / 255)
    }
    ar /= n
    ag /= n
    ab /= n
    const t = (dominance - 0.7) / 0.3
    const pull = Math.pow(t, 1.15) * 0.92
    r = r * (1 - pull) + ar * pull
    g = g * (1 - pull) + ag * pull
    b = b * (1 - pull) + ab * pull
  }

  return {
    r: roundChannel(r * 255),
    g: roundChannel(g * 255),
    b: roundChannel(b * 255),
  }
}
