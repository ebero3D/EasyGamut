import type { Rgb } from '../color/filaments'

function colorKey(p: Rgb): number {
  return (p.r << 16) | (p.g << 8) | p.b
}

function fromKey(key: number): Rgb {
  return { r: (key >> 16) & 255, g: (key >> 8) & 255, b: key & 255 }
}

export interface RegionizeResult {
  pixels: Rgb[]
  /** Connected components after cleanup. */
  regionCount: number
  /** Unique colors remaining. */
  uniqueColors: number
  /** Speckles absorbed into neighbors. */
  absorbedCells: number
}

/**
 * Turn a quantized raster into solid color regions: majority-filter jagged
 * edges, then absorb connected components smaller than `minRegionCells`
 * into the dominant bordering color. Same RGB → one flat area (vector-like).
 */
export function regionizeQuantizedImage(
  pixels: Rgb[],
  width: number,
  height: number,
  minRegionCells: number = 4,
  majorityPasses: number = 2,
): RegionizeResult {
  if (pixels.length !== width * height || width < 1 || height < 1) {
    return {
      pixels,
      regionCount: 0,
      uniqueColors: 0,
      absorbedCells: 0,
    }
  }

  const keys = new Int32Array(pixels.length)
  for (let i = 0; i < pixels.length; i++) keys[i] = colorKey(pixels[i])

  // Majority / mode filter — softens stair-step and single-pixel noise.
  const next = new Int32Array(keys.length)
  for (let pass = 0; pass < majorityPasses; pass++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x
        const counts = new Map<number, number>()
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx
            const ny = y + dy
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
            const k = keys[ny * width + nx]
            counts.set(k, (counts.get(k) ?? 0) + 1)
          }
        }
        let best = keys[i]
        let bestN = -1
        for (const [k, n] of counts) {
          if (n > bestN || (n === bestN && k === keys[i])) {
            bestN = n
            best = k
          }
        }
        next[i] = best
      }
    }
    keys.set(next)
  }

  const minCells = Math.max(1, Math.floor(minRegionCells))
  let absorbedCells = 0
  const visited = new Uint8Array(keys.length)
  const queue = new Int32Array(keys.length)
  const component = new Int32Array(keys.length)

  // Absorb tiny islands (two passes — absorbing can leave new singletons).
  for (let pass = 0; pass < 2; pass++) {
    visited.fill(0)
    for (let start = 0; start < keys.length; start++) {
      if (visited[start]) continue
      const color = keys[start]
      let qh = 0
      let qt = 0
      queue[qt++] = start
      visited[start] = 1
      let compLen = 0
      component[compLen++] = start

      while (qh < qt) {
        const i = queue[qh++]
        const x = i % width
        const y = (i / width) | 0
        const tryN = (j: number) => {
          if (j < 0 || j >= keys.length || visited[j]) return
          if (keys[j] !== color) return
          visited[j] = 1
          queue[qt++] = j
          component[compLen++] = j
        }
        if (x > 0) tryN(i - 1)
        if (x + 1 < width) tryN(i + 1)
        if (y > 0) tryN(i - width)
        if (y + 1 < height) tryN(i + width)
      }

      if (compLen >= minCells) continue

      const border = new Map<number, number>()
      for (let c = 0; c < compLen; c++) {
        const i = component[c]
        const x = i % width
        const y = (i / width) | 0
        const consider = (j: number) => {
          if (j < 0 || j >= keys.length) return
          const k = keys[j]
          if (k === color) return
          border.set(k, (border.get(k) ?? 0) + 1)
        }
        if (x > 0) consider(i - 1)
        if (x + 1 < width) consider(i + 1)
        if (y > 0) consider(i - width)
        if (y + 1 < height) consider(i + width)
      }
      if (border.size === 0) continue
      let replace = color
      let bestN = -1
      for (const [k, n] of border) {
        if (n > bestN) {
          bestN = n
          replace = k
        }
      }
      for (let c = 0; c < compLen; c++) {
        keys[component[c]] = replace
        absorbedCells++
      }
    }
  }

  // Count final regions + unique colors
  visited.fill(0)
  let regionCount = 0
  const unique = new Set<number>()
  for (let start = 0; start < keys.length; start++) {
    unique.add(keys[start])
    if (visited[start]) continue
    regionCount++
    const color = keys[start]
    let qh = 0
    let qt = 0
    queue[qt++] = start
    visited[start] = 1
    while (qh < qt) {
      const i = queue[qh++]
      const x = i % width
      const y = (i / width) | 0
      const tryN = (j: number) => {
        if (j < 0 || j >= keys.length || visited[j]) return
        if (keys[j] !== color) return
        visited[j] = 1
        queue[qt++] = j
      }
      if (x > 0) tryN(i - 1)
      if (x + 1 < width) tryN(i + 1)
      if (y > 0) tryN(i - width)
      if (y + 1 < height) tryN(i + width)
    }
  }

  const out: Rgb[] = new Array(keys.length)
  for (let i = 0; i < keys.length; i++) out[i] = fromKey(keys[i])

  return {
    pixels: out,
    regionCount,
    uniqueColors: unique.size,
    absorbedCells,
  }
}
