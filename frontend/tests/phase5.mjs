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
    const username = 'p5_' + width + '_' + Date.now()

    await page.goto('http://127.0.0.1:5174/')
    await click('Create account')
    await fill('Your name', 'Phase Five Tester')
    await fill('Username', username)
    await fill('Password', password)
    await click('Create my account')
    await page.getByRole('heading', { name: 'Your first farm belongs here', exact: true }).waitFor()

    await click('Add your first farm')
    await fill('Farm name', 'Phase 5 Field')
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
    await page.getByRole('heading', { name: 'Phase 5 Field', exact: true }).waitFor()

    // 1) Request baseline observation (November).
    await fill('From date', '2026-11-15')
    await fill('To date', '2026-11-25')
    await click('Get satellite image')
    await page.getByText('2026-11-20', { exact: true }).waitFor()

    // 2) Request latest observation (December) -> Phase 5 inspection zones auto-computed!
    await fill('From date', '2026-12-10')
    await fill('To date', '2026-12-18')
    await click('Get satellite image')
    await page.getByText('2026-12-14', { exact: true }).waitFor()

    const patches = page.getByRole('list', { name: 'Priority patches', exact: true })
    await patches.waitFor()
    await patches.getByText('Check first #1', { exact: false }).waitFor()
    await patches.getByText('Check first #2', { exact: false }).waitFor()

    // Verify water overlay toggle and area reconciliation banner.
    await page.getByText('Priority area total:', { exact: false }).waitFor()
    await page.getByText('not double-counted', { exact: false }).waitFor()
    const waterToggle = page.getByLabel('Show possible surface water overlay', { exact: false })
    await waterToggle.uncheck()
    await waterToggle.check()

    // 3) Log a farmer field visit and update subsequent recovery status.
    await page.getByLabel('What did you observe?', { exact: false }).fill('East patch leaves wilting; soil dry.')
    await click('Save visit findings')
    await page.getByText('Recorded field visits (1)', { exact: false }).waitFor()
    await page.getByText('East patch leaves wilting; soil dry.', { exact: true }).waitFor()

    const recoverySelect = page.getByLabel('Subsequent measurement status', { exact: false }).first()
    await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/inspections/') && r.request().method() === 'PATCH' && r.status() === 200),
      recoverySelect.selectOption('improving'),
    ])
    await page.waitForFunction(() => document.querySelector('.visit-recovery select')?.value === 'improving')
    assert.equal(await recoverySelect.inputValue(), 'improving')

    await page.screenshot({ path: 'test-results/phase5-' + width + '.png', fullPage: true })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

    await context.close()
    console.log(`${width} × ${height}: Phase 5 zones, disconnected patches, water overlay & visit workflow passed`)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
