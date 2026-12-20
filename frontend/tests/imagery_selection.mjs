import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:5174'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const password = 'a memorable testing passphrase'
const errors = []

try {
  for (const [width, height] of [
    [1366, 1000],
    [390, 844],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      isMobile: width < 600,
      hasTouch: width < 600,
      acceptDownloads: true,
    })
    await context.route('https://tile.openstreetmap.org/**', route => route.abort())
    await context.route('https://server.arcgisonline.com/**', route => route.abort())

    const page = await context.newPage()
    page.setDefaultTimeout(20000)
    page.on('pageerror', e => errors.push(e.stack || e.message))

    const click = name => page.getByRole('button', { name, exact: true }).first().click()
    const fill = (label, value) => page.getByLabel(label, { exact: true }).fill(value)
    const username = `img_${width}_${Date.now()}`

    await page.goto(`${BASE_URL}/`)
    await click('Create account')
    await fill('Your name', 'Imagery Farmer')
    await fill('Username', username)
    await fill('Password', password)
    await click('Create my account')
    await page.getByRole('heading', { name: 'Your first farm belongs here', exact: true }).waitFor()

    // 1. Explore an area: draw temporary polygon, search scenes, toggle footprint, then save explicitly as Farm Alpha.
    await click('Explore an area')
    await page.getByRole('heading', { name: 'Explore an area', exact: true }).waitFor()
    await click('Draw area corners')
    const exploreCanvas = page.locator('.map-canvas').first()
    await exploreCanvas.scrollIntoViewIfNeeded()
    const expBox = await exploreCanvas.boundingBox()
    for (const [rx, ry] of [
      [0.35, 0.35],
      [0.65, 0.35],
      [0.5, 0.65],
    ]) {
      if (width < 600) await page.touchscreen.tap(expBox.x + expBox.width * rx, expBox.y + expBox.height * ry)
      else await page.mouse.click(expBox.x + expBox.width * rx, expBox.y + expBox.height * ry)
    }
    assert.equal(await page.getByText('3 corners', { exact: true }).isVisible(), true)
    await click('Finish drawing')
    await fill('From date', '2026-11-15')
    await fill('To date', '2026-12-18')
    await click('Search temporary area')
    await page.getByText('Cloud across the satellite scene:', { exact: false }).first().waitFor()
    await page.getByRole('button', { name: 'Show footprint', exact: true }).first().click()
    await page.locator('.footprint-banner').getByText('Satellite scene footprint', { exact: true }).waitFor()
    await click('Hide footprint')

    await click('Save this area as a farm')
    await page.getByText('3 corners', { exact: true }).waitFor()
    await fill('Farm name', 'Farm Alpha')
    await fill('Crop', 'Cotton')
    await fill('Sowing date', '2026-06-15')
    await click('Calculate area')
    await page.getByText('Boundary checked', { exact: false }).waitFor()
    await click('Save farm')
    await page.getByRole('heading', { name: 'Farm Alpha', exact: true }).waitFor()

    // 2. Create Farm Beta to test stale search-response protection across farm switch.
    await page.getByRole('tab', { name: 'Home', exact: true }).click()
    await click('Add farm')
    await fill('Farm name', 'Farm Beta')
    await fill('Crop', 'Soybean')
    await fill('Sowing date', '2026-06-20')
    for (const [lon, lat] of [
      [75.0, 19.0],
      [75.002, 19.0],
      [75.002, 19.002],
      [75.0, 19.002],
    ]) {
      await fill('Longitude', String(lon))
      await fill('Latitude', String(lat))
      await click('Add corner')
    }
    await click('Calculate area')
    await page.getByText('Boundary checked', { exact: false }).waitFor()
    await click('Save farm')
    await page.getByRole('heading', { name: 'Farm Beta', exact: true }).waitFor()

    // Read Alpha ID cleanly from Home -> open Alpha, stall its search response, switch to Beta, release delayed response.
    await page.getByRole('tab', { name: 'Home', exact: true }).click()
    await page.getByRole('button', { name: /Farm Alpha/ }).click()
    await page.getByRole('heading', { name: 'Farm Alpha', exact: true }).waitFor()

    let releaseStaleSearch
    const staleGate = new Promise(resolve => {
      releaseStaleSearch = resolve
    })
    await page.route('**/scenes/search', async route => {
      await staleGate
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          truncated: false,
          limit_reason: null,
          pages_fetched: 1,
          items: [
            {
              provider: 'earth-search',
              product: 'sentinel-2-l2a',
              scene_id: 'S2_STALE_ALPHA_ONLY',
              acquired_at: '2026-12-10T05:30:00Z',
              native_resolution_m: 10,
              crs: 'EPSG:32643',
              cloud_cover: 5,
              footprint: null,
              analysis_status: 'not_analysed',
            },
          ],
        }),
      })
    })
    await fill('From date', '2026-11-15')
    await fill('To date', '2026-12-18')
    await click('Search scenes')
    await page.getByRole('tab', { name: 'Home', exact: true }).click()
    await page.getByRole('button', { name: /Farm Beta/ }).click()
    await page.getByRole('heading', { name: 'Farm Beta', exact: true }).waitFor()
    releaseStaleSearch()
    await page.waitForTimeout(250)
    assert.equal(await page.getByText('S2_STALE_ALPHA_ONLY').count(), 0)
    await page.unroute('**/scenes/search')

    // 3. Re-search real scenes on Farm Beta (exact coordinates matching mock COGs) and check cloud % vs coverage separation.
    await fill('From date', '2026-11-15')
    await fill('To date', '2026-12-18')
    await click('Search scenes')
    await page.getByText('S2A_NOV_BASELINE', { exact: false }).waitFor()
    await page.getByText('S2B_DEC_LATEST', { exact: false }).waitFor()
    await page.getByText('Cloud across the satellite scene: 18%', { exact: false }).waitFor()
    await page.getByText('Not analysed for this farm', { exact: false }).first().waitFor()

    // Pre-analysis footprint toggle on FarmMap.
    const novCard = page.locator('.sat-scene-card').filter({ hasText: 'S2A_NOV_BASELINE' })
    await novCard.getByRole('button', { name: 'Show footprint', exact: true }).click()
    await page.locator('.footprint-banner').getByText('Satellite scene footprint', { exact: true }).waitFor()
    const hidePreBtn = page.locator('.footprint-banner').getByRole('button', { name: 'Hide footprint', exact: true })
    await hidePreBtn.focus()
    await page.keyboard.press('Enter')
    assert.equal(await page.locator('.footprint-banner').count(), 0)

    // 4. Analyse baseline then latest explicitly selected scenes, inspect layer/footprint independence.
    await novCard.getByRole('button', { name: 'Analyse this image', exact: true }).click()
    await page.locator('.sat-meta-bar').getByText('2026-11-20', { exact: true }).waitFor()

    const decCard = page.locator('.sat-scene-card').filter({ hasText: 'S2B_DEC_LATEST' })
    await decCard.getByRole('button', { name: 'Analyse this image', exact: true }).click()
    await page.locator('.sat-meta-bar').getByText('2026-12-14', { exact: true }).waitFor()

    // Verify footprint toggle preserves selected Inspect mode + analytical layer (e.g. NDRE).
    await click('Inspect')
    const layerSelect = page.locator('#sat-layer-select')
    if (await layerSelect.count()) {
      await layerSelect.selectOption('ndre')
    }
    await decCard.getByRole('button', { name: 'Show footprint', exact: true }).click()
    await page.locator('.map-tools').getByText('Satellite scene footprint', { exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Inspect', exact: true }).getAttribute('aria-pressed'), 'true')
    if (await layerSelect.count()) {
      assert.equal(await layerSelect.inputValue(), 'ndre')
    }
    await decCard.getByRole('button', { name: 'Hide footprint', exact: true }).click()

    // 5. Verify Evidence details & CSV Export trigger.
    await page.getByText('Suggested field action:', { exact: false }).waitFor()
    await page.getByText('Supporting measurement:', { exact: false }).waitFor()
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      click('Export CSV'),
    ])
    assert.ok(dl.suggestedFilename().endsWith('.csv'))

    // 6. Edit Farm Beta boundary to v2, then reopen historical v1 result from Imagery history and check v1 metadata retained.
    await click('Edit boundary')
    await page.getByRole('heading', { name: 'Update your boundary', exact: true }).waitFor()
    await fill('Longitude', '74.9995')
    await fill('Latitude', '19.001')
    await click('Add corner')
    await click('Calculate area')
    await page.getByText('Boundary checked', { exact: false }).waitFor()
    await click('Save boundary')
    await page.getByRole('heading', { name: 'Farm Beta', exact: true }).waitFor()

    await page.getByRole('heading', { name: 'Imagery history', exact: true }).waitFor()
    await page.locator('.sat-history-table').getByRole('button', { name: 'Open result', exact: true }).first().click()
    await page.getByText('This image was analysed using boundary version 1', { exact: false }).waitFor()

    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await context.close()
    console.log(`${width} × ${height}: Imagery search, selection, history, footprint, CSV export & Explore an area passed`)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
