import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const out = '/opt/cursor/artifacts/screenshots'
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
await page.goto('http://127.0.0.1:43123/', { waitUntil: 'networkidle' })

// Fresh session — no remembered profile
await page.evaluate(() => {
  localStorage.clear()
})
await page.reload({ waitUntil: 'networkidle' })
await page.waitForTimeout(400)

const status = await page.locator('text=No profile loaded').first().textContent()
console.log('status:', status)
if (!status?.includes('No profile loaded')) {
  throw new Error('expected no profile loaded')
}

await page.screenshot({
  path: join(out, 'profile-gate-empty.png'),
  fullPage: false,
})

// Create New Profile
await page.getByRole('button', { name: 'Create New Profile' }).click()
await page.getByRole('dialog').waitFor()
await page.getByText('Match your filament').waitFor()
await page.screenshot({
  path: join(out, 'profile-create-dialog.png'),
  fullPage: false,
})

await page.getByRole('button', { name: 'Continue' }).click()
await page.locator('#new-profile-name').fill('Studio-Matte-v1')
await page.getByRole('button', { name: 'Save profile' }).click()

await page.waitForTimeout(800)
const loaded = await page
  .locator('text=Loaded profile: Studio-Matte-v1')
  .first()
  .textContent()
console.log('loaded:', loaded)

const fileLabel = await page
  .locator('text=calibration-wheel.webp')
  .first()
  .textContent()
  .catch(() => null)
console.log('wheel file:', fileLabel)
if (!fileLabel?.includes('calibration-wheel')) {
  throw new Error('expected calibration wheel loaded after create')
}

await page.screenshot({
  path: join(out, 'profile-created-loaded.png'),
  fullPage: false,
})

// Calculate should be enabled with profile + wheel
const calc = page.getByRole('button', { name: /^Calculate$/ })
await calc.click()
await page.waitForTimeout(2000)

console.log('UI_REORG_SMOKE_OK')
await browser.close()
