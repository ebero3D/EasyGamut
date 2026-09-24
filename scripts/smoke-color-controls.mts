import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const out = '/opt/cursor/artifacts/screenshots'
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 920 } })
await page.goto('http://127.0.0.1:43123/', { waitUntil: 'networkidle' })
await page.evaluate(() => localStorage.clear())
await page.reload({ waitUntil: 'networkidle' })
await page.waitForTimeout(300)

await page.getByRole('button', { name: 'Create New Profile' }).click()
await page.getByRole('dialog').waitFor()
await page.getByRole('button', { name: 'Desaturate' }).waitFor()
await page.getByRole('button', { name: 'Lighten' }).waitFor()
await page.getByRole('button', { name: 'Darken' }).waitFor()
await page.locator('text=Hex').first().waitFor()

// Tweak RGB via number field
const r = page.locator('#create-rgb-hex').or(page.locator('input').filter({ hasText: '' }))
// Use hex field
const hex = page.locator('#create-rgb-hex')
await hex.fill('#00c8c3')
await page.waitForTimeout(200)

await page.screenshot({
  path: join(out, 'color-picker-create.png'),
  fullPage: false,
})

await page.getByRole('button', { name: 'Continue' }).click()
await page.locator('#new-profile-name').fill('Picker-Test-v1')
await page.getByRole('button', { name: 'Save profile' }).click()
await page.waitForTimeout(700)

await page.getByRole('button', { name: 'Filament colors' }).click()
await page.getByRole('button', { name: 'Desaturate' }).waitFor()
await page.screenshot({
  path: join(out, 'color-picker-tune.png'),
  fullPage: false,
})

await page.getByRole('button', { name: 'Controls' }).click()
await page.locator('text=Frame border mm').waitFor()
await page.locator('text=Framed print').waitFor()
await page.locator('text=Flip horizontal').waitFor()
await page.locator('text=Back panel color').waitFor()
await page.locator('text=Back panel layers').waitFor()
await page.locator('text=possible mixes').waitFor()
await page.locator('text=Max colors / vectorize').waitFor()
await page.locator('text=Smallest color piece mm').waitFor()
await page.screenshot({
  path: join(out, 'controls-frame-settings.png'),
  fullPage: false,
})

console.log('COLOR_CONTROLS_SMOKE_OK')
await browser.close()
