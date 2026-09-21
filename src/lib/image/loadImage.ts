import type { Rgb } from '../color/filaments'

export interface ImageGrid {
  width: number
  height: number
  pixels: Rgb[]
  sourceWidthPx: number
  sourceHeightPx: number
  widthMm: number
  heightMm: number
  cellMm: number
}

export interface ScaleSettings {
  /** Physical width in mm (height derived from aspect) */
  widthMm: number
  /** Square color pixel size in mm (adjustable mode only) */
  pixelSizeMm: number
}

/**
 * When false (default), each source image pixel becomes one color cell and
 * physical cell size is printWidthMm / imageWidthPx. Tiny regions are left
 * as-is for the slicer to ignore.
 *
 * Set true to restore the older adjustable pixel-size mm control + downsample.
 */
export const USE_ADJUSTABLE_PIXEL_SIZE = false

/** Only used when USE_ADJUSTABLE_PIXEL_SIZE is true. */
const MAX_CELLS_ADJUSTABLE = 96

export async function loadImageFile(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not read image pixels.')
    ctx.drawImage(img, 0, 0)
    const out = new Image()
    out.src = canvas.toDataURL('image/png')
    await out.decode()
    return out
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function defaultWidthMm(img: HTMLImageElement): number {
  const aspect = img.naturalWidth / img.naturalHeight
  if (aspect >= 1) return 80
  return Math.round(80 * aspect * 10) / 10
}

export function heightFromWidth(
  widthMm: number,
  sourceWidthPx: number,
  sourceHeightPx: number,
): number {
  const aspect = sourceWidthPx / Math.max(1, sourceHeightPx)
  return Math.round((widthMm / aspect) * 100) / 100
}

export function widthFromHeight(
  heightMm: number,
  sourceWidthPx: number,
  sourceHeightPx: number,
): number {
  const aspect = sourceWidthPx / Math.max(1, sourceHeightPx)
  return Math.round(heightMm * aspect * 100) / 100
}

function readPixels(
  img: HTMLImageElement,
  gridW: number,
  gridH: number,
  smooth: boolean,
): Rgb[] {
  const canvas = document.createElement('canvas')
  canvas.width = gridW
  canvas.height = gridH
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Could not create canvas for image resampling.')

  ctx.imageSmoothingEnabled = smooth
  if (smooth) ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, gridW, gridH)
  const data = ctx.getImageData(0, 0, gridW, gridH).data

  const pixels: Rgb[] = new Array(gridW * gridH)
  for (let i = 0; i < gridW * gridH; i++) {
    const o = i * 4
    const a = data[o + 3] / 255
    pixels[i] = {
      r: Math.round(data[o] * a + 255 * (1 - a)),
      g: Math.round(data[o + 1] * a + 255 * (1 - a)),
      b: Math.round(data[o + 2] * a + 255 * (1 - a)),
    }
  }
  return pixels
}

/**
 * Build a color grid from the source image.
 *
 * Native mode (default): 1 source pixel → 1 cell. Cell size in mm is
 * derived from the print width so the physical sheet matches widthMm.
 *
 * Adjustable mode: resample to widthMm / pixelSizeMm cells (legacy).
 */
export function resampleToGrid(
  img: HTMLImageElement,
  widthMm: number,
  pixelSizeMm: number,
): ImageGrid {
  const sourceWidthPx = img.naturalWidth
  const sourceHeightPx = img.naturalHeight
  const heightMm = heightFromWidth(widthMm, sourceWidthPx, sourceHeightPx)

  if (!USE_ADJUSTABLE_PIXEL_SIZE) {
    const gridW = Math.max(1, sourceWidthPx)
    const gridH = Math.max(1, sourceHeightPx)
    const pixels = readPixels(img, gridW, gridH, false)
    return {
      width: gridW,
      height: gridH,
      pixels,
      sourceWidthPx,
      sourceHeightPx,
      widthMm,
      heightMm,
      cellMm: widthMm / gridW,
    }
  }

  // --- Adjustable pixel-size path (revert: set USE_ADJUSTABLE_PIXEL_SIZE true) ---
  const cellMm = Math.max(0.2, pixelSizeMm)
  let gridW = Math.max(1, Math.round(widthMm / cellMm))
  let gridH = Math.max(1, Math.round(heightMm / cellMm))

  const long = Math.max(gridW, gridH)
  if (long > MAX_CELLS_ADJUSTABLE) {
    const scale = MAX_CELLS_ADJUSTABLE / long
    gridW = Math.max(1, Math.round(gridW * scale))
    gridH = Math.max(1, Math.round(gridH * scale))
  }

  const pixels = readPixels(img, gridW, gridH, true)
  return {
    width: gridW,
    height: gridH,
    pixels,
    sourceWidthPx,
    sourceHeightPx,
    widthMm,
    heightMm,
    cellMm: widthMm / gridW,
  }
}

export function gridToImageData(grid: ImageGrid, colors: Rgb[]): ImageData {
  const data = new Uint8ClampedArray(grid.width * grid.height * 4)
  const n = grid.width * grid.height
  for (let i = 0; i < n; i++) {
    const c = colors[i]
    const o = i * 4
    if (!c) {
      data[o] = 0
      data[o + 1] = 0
      data[o + 2] = 0
      data[o + 3] = 255
      continue
    }
    data[o] = c.r
    data[o + 1] = c.g
    data[o + 2] = c.b
    data[o + 3] = 255
  }
  return new ImageData(data, grid.width, grid.height)
}
