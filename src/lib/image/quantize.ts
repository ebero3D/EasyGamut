import type { Rgb } from '../color/filaments'
import { rgbToLab } from '../color/forwardModel'

export const MIN_MAX_COLORS = 0
/** 0 = off (use every sampled color). */
export const MAX_MAX_COLORS = 256
export const DEFAULT_MAX_COLORS = 0

interface LabPx {
  r: number
  g: number
  b: number
  L: number
  a: number
  bCh: number
  index: number
}

/**
 * Reduce an image to at most `maxColors` representative colors (median-cut in
 * Lab). Returns a new pixel array; original is unchanged.
 * Pass maxColors ≤ 0 or ≥ unique count to leave pixels alone.
 */
export function quantizePixels(pixels: Rgb[], maxColors: number): Rgb[] {
  const limit = Math.floor(maxColors)
  if (limit <= 0 || pixels.length === 0) return pixels

  const unique = new Map<number, number>()
  for (const p of pixels) {
    const key = (p.r << 16) | (p.g << 8) | p.b
    unique.set(key, (unique.get(key) ?? 0) + 1)
  }
  if (unique.size <= limit) return pixels

  const points: LabPx[] = new Array(pixels.length)
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i]
    const [L, a, bCh] = rgbToLab(p)
    points[i] = { r: p.r, g: p.g, b: p.b, L, a, bCh, index: i }
  }

  const boxes: LabPx[][] = [points]
  while (boxes.length < limit) {
    let best = -1
    let bestRange = -1
    for (let i = 0; i < boxes.length; i++) {
      const range = boxRange(boxes[i])
      if (range > bestRange && boxes[i].length > 1) {
        bestRange = range
        best = i
      }
    }
    if (best < 0) break
    const [left, right] = splitBox(boxes[best])
    boxes.splice(best, 1, left, right)
  }

  const out: Rgb[] = new Array(pixels.length)
  for (const box of boxes) {
    const avg = averageRgb(box)
    for (const p of box) out[p.index] = avg
  }
  return out
}

function boxRange(box: LabPx[]): number {
  if (box.length === 0) return 0
  let minL = Infinity
  let maxL = -Infinity
  let minA = Infinity
  let maxA = -Infinity
  let minB = Infinity
  let maxB = -Infinity
  for (const p of box) {
    if (p.L < minL) minL = p.L
    if (p.L > maxL) maxL = p.L
    if (p.a < minA) minA = p.a
    if (p.a > maxA) maxA = p.a
    if (p.bCh < minB) minB = p.bCh
    if (p.bCh > maxB) maxB = p.bCh
  }
  return Math.max(maxL - minL, maxA - minA, maxB - minB)
}

function splitBox(box: LabPx[]): [LabPx[], LabPx[]] {
  let minL = Infinity
  let maxL = -Infinity
  let minA = Infinity
  let maxA = -Infinity
  let minB = Infinity
  let maxB = -Infinity
  for (const p of box) {
    if (p.L < minL) minL = p.L
    if (p.L > maxL) maxL = p.L
    if (p.a < minA) minA = p.a
    if (p.a > maxA) maxA = p.a
    if (p.bCh < minB) minB = p.bCh
    if (p.bCh > maxB) maxB = p.bCh
  }
  const rL = maxL - minL
  const rA = maxA - minA
  const rB = maxB - minB
  const axis: 'L' | 'a' | 'bCh' =
    rL >= rA && rL >= rB ? 'L' : rA >= rB ? 'a' : 'bCh'

  const sorted = [...box].sort((u, v) => u[axis] - v[axis])
  const mid = Math.max(1, Math.floor(sorted.length / 2))
  return [sorted.slice(0, mid), sorted.slice(mid)]
}

function averageRgb(box: LabPx[]): Rgb {
  let r = 0
  let g = 0
  let b = 0
  for (const p of box) {
    r += p.r
    g += p.g
    b += p.b
  }
  const n = box.length || 1
  return {
    r: Math.round(r / n),
    g: Math.round(g / n),
    b: Math.round(b / n),
  }
}
