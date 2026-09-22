import type { Rgb } from '@/lib/color/filaments'

export function clampByte(n: number): number {
  return Math.min(255, Math.max(0, Math.round(n)))
}

export function rgbToCss(rgb: Rgb): string {
  return `rgb(${clampByte(rgb.r)}, ${clampByte(rgb.g)}, ${clampByte(rgb.b)})`
}

export function rgbToHex(rgb: Rgb): string {
  const h = (n: number) => clampByte(n).toString(16).padStart(2, '0')
  return `#${h(rgb.r)}${h(rgb.g)}${h(rgb.b)}`
}

export function hexToRgb(hex: string): Rgb | null {
  const raw = hex.trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) return null
  return {
    r: parseInt(raw.slice(0, 2), 16),
    g: parseInt(raw.slice(2, 4), 16),
    b: parseInt(raw.slice(4, 6), 16),
  }
}

/** HSV with h in [0,360), s/v in [0,1]. */
export interface Hsv {
  h: number
  s: number
  v: number
}

export function rgbToHsv(rgb: Rgb): Hsv {
  const r = rgb.r / 255
  const g = rgb.g / 255
  const b = rgb.b / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60
    else if (max === g) h = ((b - r) / d + 2) * 60
    else h = ((r - g) / d + 4) * 60
  }
  const s = max === 0 ? 0 : d / max
  return { h, s, v: max }
}

export function hsvToRgb(hsv: Hsv): Rgb {
  const h = ((hsv.h % 360) + 360) % 360
  const s = Math.min(1, Math.max(0, hsv.s))
  const v = Math.min(1, Math.max(0, hsv.v))
  const c = v * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = v - c
  let rp = 0
  let gp = 0
  let bp = 0
  if (h < 60) [rp, gp, bp] = [c, x, 0]
  else if (h < 120) [rp, gp, bp] = [x, c, 0]
  else if (h < 180) [rp, gp, bp] = [0, c, x]
  else if (h < 240) [rp, gp, bp] = [0, x, c]
  else if (h < 300) [rp, gp, bp] = [x, 0, c]
  else [rp, gp, bp] = [c, 0, x]
  return {
    r: clampByte((rp + m) * 255),
    g: clampByte((gp + m) * 255),
    b: clampByte((bp + m) * 255),
  }
}

/** Pull toward gray by `amount` (0–1). */
export function desaturateRgb(rgb: Rgb, amount = 0.18): Rgb {
  const a = Math.min(1, Math.max(0, amount))
  const gray = 0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b
  return {
    r: clampByte(rgb.r + (gray - rgb.r) * a),
    g: clampByte(rgb.g + (gray - rgb.g) * a),
    b: clampByte(rgb.b + (gray - rgb.b) * a),
  }
}

/** Move toward white by `amount` (0–1). */
export function lightenRgb(rgb: Rgb, amount = 0.12): Rgb {
  const a = Math.min(1, Math.max(0, amount))
  return {
    r: clampByte(rgb.r + (255 - rgb.r) * a),
    g: clampByte(rgb.g + (255 - rgb.g) * a),
    b: clampByte(rgb.b + (255 - rgb.b) * a),
  }
}

/** Move toward black by `amount` (0–1). */
export function darkenRgb(rgb: Rgb, amount = 0.12): Rgb {
  const a = Math.min(1, Math.max(0, amount))
  return {
    r: clampByte(rgb.r * (1 - a)),
    g: clampByte(rgb.g * (1 - a)),
    b: clampByte(rgb.b * (1 - a)),
  }
}
