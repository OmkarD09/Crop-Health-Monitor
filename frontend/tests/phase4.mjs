import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const password = 'a memorable testing passphrase'
const errors = []

try {
  for (const [width, height] of [[1366, 1000], [390, 844]]) {
    const context = await browser.newContext({
      viewport: { width, height },
      isMobile: width < 600,
      hasTouch: width < 600,
    })
    await context.route('https://tile.openstreetmap.org/**', route => route.abort())
    const page = await context.newPage()
    page.setDefaultTimeout(20000)
    page.on('pageerror', e => errors.push(e.stack || e.message))

    const click = name => page.getByRole('button', { name, exact: true }).click()
    const fill = (label, value) => page.getByLabel(label, { exact: true }).fill(value)
    const username = 'p4_' + width + '_' + Date.now()

    await page.goto('http://127.0.0.1:5174/')
    await click('Create account')
    await fill('Your name', 'Phase Four Tester')
    await fill('Username', username)
    await fill('Password', password)
    await click('Create my account')
    await page.getByRole('heading', { name: 'Your first farm belongs here', exact: true }).waitFor()

    await click('Add your first farm')
    await fill('Farm name', 'Phase 4 Field')
    await fill('Crop', 'Cotton')
    await fill('Sowing date', '2026-06-15')
    for (const [lon, lat] of [[75, 19], [75.002, 19], [75.002, 19.002], [75, 19.002]]) {
      await fill('Longitude', String(lon))
      await fill('Latitude', String(lat))
      await click('Add corner')
    }
    await click('Calculate area')
    await page.getByText('Boundary checked', { exact: false }).waitFor()
    await click('Save farm')
    await page.getByRole('heading', { name: 'Phase 4 Field', exact: true }).waitFor()

    await fill('From date', '2026-12-01')
    await fill('To date', '2026-12-18')
    await click('Get satellite image')

    await page.getByText('ACQUISITION DATE', { exact: true }).waitFor()
    const layerSelect = page.getByLabel('Layer', { exact: true })
    await layerSelect.waitFor()

    // Switch to 20 m NDRE and verify native 20 m metadata in inspector.
    await layerSelect.selectOption('ndre')
    await page.getByText('native 20 m', { exact: false }).waitFor()

    // Switch to Sentinel-1 ΔVH dB radar change and verify separation from optical greenness.
    await layerSelect.selectOption('radar_change')
    await page.getByText('dB median', { exact: false }).waitFor()
    await page.getByText('Strong / change', { exact: true }).waitFor()
    await page.locator('.sat-spot-card').getByText('3.01 dB', { exact: true }).waitFor()

    // Verify all 4 source availability cards are rendered.
    const sourcesGrid = page.getByLabel('Satellite source availability', { exact: true })
    await sourcesGrid.waitFor()
    const gridText = await sourcesGrid.innerText()
    assert.match(gridText, /Sentinel-2 Optical/)
    assert.match(gridText, /Sentinel-1 Radar/)
    assert.match(gridText, /Resourcesat-2A LISS-IV/)
    assert.match(gridText, /EnMAP Hyperspectral/)

    await page.screenshot({ path: 'test-results/phase4-' + width + '.png', fullPage: true })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

    await context.close()
    console.log(`${width} × ${height}: Phase 4 optical indices, 20 m resolution, radar dB & 4-source status passed`)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
