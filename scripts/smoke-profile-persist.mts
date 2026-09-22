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
    whiteBackingLayers: 2,
    borderWidthMm: 1.2,
    borderRadiusMm: 3,
  },
}

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage()
await page.goto('http://127.0.0.1:43123/', { waitUntil: 'networkidle' })

await page.getByRole('button', { name: 'Profile' }).click()
await page.waitForTimeout(300)

const fileName = 'Bambu-X1C-v3.chromasheet.json'
await page.locator('input[type="file"][accept*="chromasheet"]').setInputFiles({
  name: fileName,
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(profile, null, 2)),
})
await page.waitForTimeout(500)

const nameVal = await page.locator('#profile-name').inputValue()
console.log('profile name after upload:', nameVal)
if (nameVal !== 'Bambu-X1C-v3') {
  throw new Error(`Expected Bambu-X1C-v3, got ${nameVal}`)
}

await page.screenshot({
  path: join(out, 'profile-named-from-file.png'),
  fullPage: false,
})

const stored = await page.evaluate(() =>
  localStorage.getItem('chromasheet.profile.v3'),
)
if (!stored) throw new Error('profile not in localStorage')
const parsed = JSON.parse(stored) as { name: string; settings: { mixLayers: number } }
console.log('stored name:', parsed.name, 'mixLayers:', parsed.settings.mixLayers)
if (parsed.name !== 'Bambu-X1C-v3') throw new Error('localStorage name wrong')
if (parsed.settings.mixLayers !== 14) throw new Error('mixLayers not saved')

await page.reload({ waitUntil: 'networkidle' })
await page.getByRole('button', { name: 'Profile' }).click()
await page.waitForTimeout(400)
const afterReload = await page.locator('#profile-name').inputValue()
console.log('profile name after reload:', afterReload)
if (afterReload !== 'Bambu-X1C-v3') {
  throw new Error(`After reload expected Bambu-X1C-v3, got ${afterReload}`)
}
await page.screenshot({
  path: join(out, 'profile-restored-on-reload.png'),
  fullPage: false,
})

console.log('SMOKE OK')
await browser.close()
