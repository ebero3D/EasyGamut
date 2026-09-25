import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const out = '/opt/cursor/artifacts/screenshots'
mkdirSync(out, { recursive: true })

const profile = {
  kind: 'chromasheet.profile',
  version: 3,
  name: 'should-be-overridden',
  exportedAt: new Date().toISOString(),
  settings: {
    filaments: {
      cyan: {
        rgb: { r: 0, g: 180, b: 220 },
        transmission: 0.55,
        allowOnFirstLayer: true,
      },
      magenta: {
        rgb: { r: 200, g: 40, b: 140 },
        transmission: 0.5,
        allowOnFirstLayer: true,
      },
      yellow: {
        rgb: { r: 240, g: 210, b: 40 },
        transmission: 0.6,
        allowOnFirstLayer: true,
      },
      black: {
        rgb: { r: 20, g: 20, b: 24 },
        transmission: 0.15,
        allowOnFirstLayer: true,
      },
      white: {
        rgb: { r: 245, g: 245, b: 248 },
        transmission: 0.85,
        allowOnFirstLayer: true,
      },
    },
    firstLayer: {
      policy: 'closest',
      priorityOrder: ['cyan', 'magenta', 'yellow', 'black', 'white'],
    },
    pixelSizeMm: 1,
    layerHeightMm: 0.12,
    mixLayers: 14,
    backingColor: 'black',
    backingLayers: 2,
    borderWidthMm: 1.2,
    borderRadiusMm: 3,
    minColorPieceMm: 0.3,
    maxColors: 64,
    svgSmoothFactor: 2.5,
  },
}

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage()
await page.goto('http://127.0.0.1:43123/', { waitUntil: 'networkidle' })
await page.evaluate(() => localStorage.clear())
await page.reload({ waitUntil: 'networkidle' })

const fileName = 'Bambu-X1C-v3.chromasheet.json'
await page.locator('input[type="file"][accept*="chromasheet"]').setInputFiles({
  name: fileName,
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(profile, null, 2)),
})
await page.waitForTimeout(500)

const status = await page.locator('text=Loaded profile:').first().textContent()
console.log('profile status after upload:', status)
if (!status?.includes('Bambu-X1C-v3')) {
  throw new Error(`Expected Loaded profile: Bambu-X1C-v3, got ${status}`)
}

await page.screenshot({
  path: join(out, 'profile-named-from-file.png'),
  fullPage: false,
})

const stored = await page.evaluate(() =>
  localStorage.getItem('chromasheet.profile.v3'),
)
if (!stored) throw new Error('profile not in localStorage')
const parsed = JSON.parse(stored) as {
  name: string
  settings: {
    mixLayers: number
    backingLayers?: number
    backingColor?: string
    maxColors?: number
    svgSmoothFactor?: number
  }
}
console.log('stored name:', parsed.name, 'mixLayers:', parsed.settings.mixLayers)
if (parsed.name !== 'Bambu-X1C-v3') throw new Error('localStorage name wrong')
if (parsed.settings.mixLayers !== 14) throw new Error('mixLayers not saved')
if (parsed.settings.backingLayers !== 2) {
  throw new Error('backingLayers not saved')
}
if (parsed.settings.backingColor !== 'black') {
  throw new Error('backingColor not saved')
}
if (parsed.settings.maxColors !== 64) {
  throw new Error('maxColors not saved')
}
if (parsed.settings.svgSmoothFactor !== 2.5) {
  throw new Error('svgSmoothFactor not saved')
}

await page.reload({ waitUntil: 'networkidle' })
await page.waitForTimeout(400)
const afterReload = await page
  .locator('text=Loaded profile:')
  .first()
  .textContent()
console.log('profile status after reload:', afterReload)
if (!afterReload?.includes('Bambu-X1C-v3')) {
  throw new Error(`After reload expected Bambu-X1C-v3, got ${afterReload}`)
}
await page.screenshot({
  path: join(out, 'profile-restored-on-reload.png'),
  fullPage: false,
})

console.log('SMOKE OK')
await browser.close()
