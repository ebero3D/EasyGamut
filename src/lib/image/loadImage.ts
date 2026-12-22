import type { Rgb } from '../color/filaments'

export interface ImageGrid {
  width: number
  height: number
  pixels: Rgb[]
  sourceWidthPx: number
  sourceHeightPx: number
  widthMm: number
  heightMm: number
  /** Physical size of one color cell on the print (widthMm / grid width). */
  cellMm: number
  /**
   * Present when the grid is coarser than the source bitmap.
   * Happens only when the source is finer than the print can resolve, or
   * the browser safety ceiling is hit — never as an arbitrary quality cut.
   */
  limitedFrom?: { width: number; height: number; reason: GridLimitReason }
}

export type GridLimitReason = 'print-resolution' | 'browser-safety'

export interface ScaleSettings {
  /** Physical width in mm (height derived from aspect) */
  widthMm: number
  /** Square color pixel size in mm (adjustable mode only) */
  pixelSizeMm: number
}

/**
 * When false (default), each source image pixel becomes one color cell and
 * physical cell size is printWidthMm / imageWidthPx.
 *
 * Set true to restore the older adjustable pixel-size mm control + downsample.
 */
export const USE_ADJUSTABLE_PIXEL_SIZE = false

/** Only used when USE_ADJUSTABLE_PIXEL_SIZE is true. */
const MAX_CELLS_ADJUSTABLE = 96

/** Longest print edge allowed (typical large consumer build plate). */
export const MAX_PRINT_MM = 400

/** Shortest print edge we allow in the size controls. */
export const MIN_PRINT_MM = 20

/** Default: fit the image’s long side to this many mm on first upload. */
export const DEFAULT_PRINT_LONG_SIDE_MM = 200
/** Default print size (long side) for the calibration wheel, unless the user changes it. */
export const CALIBRATION_WHEEL_SIZE_MM = 50

/**
 * Smallest printable color feature in XY (Arachne-friendly).
 * Sized for a 0.4 mm nozzle (~0.3 mm min line). For a future 0.2 mm nozzle,
 * drop toward ~0.2 mm — keep the constant in one place, no UI required.
 */
export const MIN_PRINTABLE_FEATURE_MM = 0.3

/**
 * Smallest color cell we sample to at the chosen print size.
 * Matches {@link MIN_PRINTABLE_FEATURE_MM} so we do not invent sub-extrusion
 * detail the slicer cannot keep.
 */
export const MIN_MEANINGFUL_CELL_MM = MIN_PRINTABLE_FEATURE_MM

/**
 * Finer floor reserved for a 0.2 mm nozzle workflow later.
 * Not used by default; swap into MIN_PRINTABLE_FEATURE_MM when ready.
 */
export const MIN_PRINTABLE_FEATURE_MM_FINE_NOZZLE = 0.2

/**
 * Hard ceiling so Calculate + 3MF stay inside browser memory. With greedy
 * meshing this still supports a large high-detail sheet (up to ~1000²,
 * i.e. ~300×300 mm at 0.3 mm cells).
 */
export const MAX_GRID_CELLS = 1_000_000

/** @deprecated Use MAX_GRID_CELLS — kept so older UI strings compile during edit. */
export const MAX_NATIVE_CELLS = MAX_GRID_CELLS

type ImageWithBlob = HTMLImageElement & { __easygamutObjectUrl?: string }

/** Revoke a previous upload's object URL when replacing the image. */
export function releaseImageFile(img: HTMLImageElement | null | undefined) {
  if (!img) return
  const url = (img as ImageWithBlob).__easygamutObjectUrl
  if (url) {
    URL.revokeObjectURL(url)
    delete (img as ImageWithBlob).__easygamutObjectUrl
  }
}

function fitWithinMaxCells(
  sourceW: number,
  sourceH: number,
  maxCells: number,
): { width: number; height: number } {
  const total = sourceW * sourceH
  if (total <= maxCells) {
    return { width: sourceW, height: sourceH }
  }
  const scale = Math.sqrt(maxCells / total)
  let width = Math.max(1, Math.round(sourceW * scale))
  let height = Math.max(1, Math.round(sourceH * scale))
  while (width * height > maxCells && (width > 1 || height > 1)) {
    if (width >= height && width > 1) width -= 1
    else if (height > 1) height -= 1
    else break
  }
  return { width, height }
}

/**
 * Decode an image file without a PNG/base64 round-trip (that alone can OOM
 * multi-megapixel photos). Keeps a blob URL on the element until released.
 */
export async function loadImageFile(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  const img = new Image() as ImageWithBlob
  img.decoding = 'async'
  img.__easygamutObjectUrl = url
  img.src = url
  try {
    await img.decode()
    return img
  } catch (err) {
    releaseImageFile(img)
    throw err
  }
}

/** Fit the long side of the image to `longSideMm`, clamped to the build plate. */
export function defaultWidthMm(
  img: HTMLImageElement,
  longSideMm: number = DEFAULT_PRINT_LONG_SIDE_MM,
): number {
  const sourceW = img.naturalWidth
  const sourceH = img.naturalHeight
  const aspect = sourceW / Math.max(1, sourceH)
  const target = Math.min(MAX_PRINT_MM, Math.max(MIN_PRINT_MM, longSideMm))
  if (aspect >= 1) {
    return clampWidthToBuildPlate(target, sourceW, sourceH)
  }
  // Portrait: long side is height
  return clampWidthToBuildPlate(
    widthFromHeight(target, sourceW, sourceH),
    sourceW,
    sourceH,
  )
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

/** Ensure max(width, height) ≤ MAX_PRINT_MM (and ≥ MIN on the long side). */
export function clampWidthToBuildPlate(
  widthMm: number,
  sourceWidthPx: number,
  sourceHeightPx: number,
): number {
  let w = widthMm
  let h = heightFromWidth(w, sourceWidthPx, sourceHeightPx)
  const long = Math.max(w, h)
  if (long > MAX_PRINT_MM) {
    if (w >= h) {
      w = MAX_PRINT_MM
    } else {
      w = widthFromHeight(MAX_PRINT_MM, sourceWidthPx, sourceHeightPx)
    }
    h = heightFromWidth(w, sourceWidthPx, sourceHeightPx)
  }
  const shortMin = MIN_PRINT_MM
  if (Math.max(w, h) < shortMin) {
    if (w >= h) w = shortMin
    else w = widthFromHeight(shortMin, sourceWidthPx, sourceHeightPx)
  }
  return Math.round(w * 100) / 100
}

/**
 * Choose grid resolution:
 * 1. Prefer one color cell per source pixel (exact match).
 * 2. If the source is finer than MIN_MEANINGFUL_CELL_MM at this print size,
 *    sample down to printable resolution only (still image-aligned).
 * 3. If that still exceeds MAX_GRID_CELLS, fit the safety ceiling.
 */
export function chooseGridSize(
  sourceW: number,
  sourceH: number,
  widthMm: number,
  heightMm: number,
  minFeatureMm: number = MIN_MEANINGFUL_CELL_MM,
): {
  width: number
  height: number
  limitedFrom?: ImageGrid['limitedFrom']
} {
  let width = Math.max(1, sourceW)
  let height = Math.max(1, sourceH)
  let limitedFrom: ImageGrid['limitedFrom']

  const floorMm = Math.max(0.15, minFeatureMm)
  const printCapW = Math.max(1, Math.floor(widthMm / floorMm))
  const printCapH = Math.max(1, Math.floor(heightMm / floorMm))
  if (width > printCapW || height > printCapH) {
    const scale = Math.min(printCapW / width, printCapH / height, 1)
    width = Math.max(1, Math.round(sourceW * scale))
    height = Math.max(1, Math.round(sourceH * scale))
    limitedFrom = {
      width: sourceW,
      height: sourceH,
      reason: 'print-resolution',
    }
  }

  if (width * height > MAX_GRID_CELLS) {
    const fitted = fitWithinMaxCells(width, height, MAX_GRID_CELLS)
    width = fitted.width
    height = fitted.height
    limitedFrom = {
      width: sourceW,
      height: sourceH,
      reason: 'browser-safety',
    }
  }

  return { width, height, limitedFrom }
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

  // Nearest-neighbor when 1:1 (or integer-ish) so color cells match source
  // pixels exactly. Smooth only when we must sample down.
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
 * Native mode (default): one source pixel → one color cell whenever the
 * print size can resolve it. Physical cell size = widthMm / gridWidth.
 */
export function resampleToGrid(
  img: HTMLImageElement,
  widthMm: number,
  pixelSizeMm: number,
  minColorPieceMm: number = MIN_MEANINGFUL_CELL_MM,
): ImageGrid {
  const sourceWidthPx = img.naturalWidth
  const sourceHeightPx = img.naturalHeight
  const clampedW = clampWidthToBuildPlate(
    widthMm,
    sourceWidthPx,
    sourceHeightPx,
  )
  const heightMm = heightFromWidth(clampedW, sourceWidthPx, sourceHeightPx)

  if (!USE_ADJUSTABLE_PIXEL_SIZE) {
    const chosen = chooseGridSize(
      sourceWidthPx,
      sourceHeightPx,
      clampedW,
      heightMm,
      minColorPieceMm,
    )
    const gridW = chosen.width
    const gridH = chosen.height
    const oneToOne =
      gridW === sourceWidthPx && gridH === sourceHeightPx
    const pixels = readPixels(img, gridW, gridH, !oneToOne)
    return {
      width: gridW,
      height: gridH,
      pixels,
      sourceWidthPx,
      sourceHeightPx,
      widthMm: clampedW,
      heightMm,
      cellMm: clampedW / gridW,
      limitedFrom: chosen.limitedFrom,
    }
  }

  // --- Adjustable pixel-size path (revert: set USE_ADJUSTABLE_PIXEL_SIZE true) ---
  const cellMm = Math.max(minColorPieceMm, pixelSizeMm)
  let gridW = Math.max(1, Math.round(clampedW / cellMm))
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
    widthMm: clampedW,
    heightMm,
    cellMm: clampedW / gridW,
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
