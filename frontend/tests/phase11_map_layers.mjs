import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const password = 'a memorable testing passphrase'
const errors = []

async function assertMapTouchTargets(page) {
  const small = await page.evaluate(() => {
    const els = [
      ...document.querySelectorAll(
        '.gmap-search-box button, .gmap-basemap-switch button, .gmap-float-btn, .sat-toolbar button, .sat-mode-group button'
      ),
    ]
    return els
      .filter(el => {
        const s = getComputedStyle(el)
        const r = el.getBoundingClientRect()
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0 && r.height < 44
      })
      .map(el => ({ text: el.innerText.trim(), h: Math.round(el.getBoundingClientRect().height) }))
  })
  assert.deepEqual(small, [], `Map controls must be >= 44px tall: ${JSON.stringify(small)}`)
}

try {
  for (const [width, height] of [
    [1366, 1000],
    [390, 844],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      isMobile: width < 600,
      hasTouch: width < 600,
    })
    await context.route('https://tile.openstreetmap.org/**', route => route.abort())
    await context.route('https://server.arcgisonline.com/**', route => route.abort())
    await context.route('https://photon.komoot.io/api/**', route =>
      route.fulfill({
        json: {
          features: [
            {
              geometry: { coordinates: [73.11, 18.99] },
              properties: { name: 'Panvel', state: 'Maharashtra' },
            },
          ],
        },
      })
    )

    const page = await context.newPage()
    page.setDefaultTimeout(20000)
    page.on('pageerror', e => errors.push(e.stack || e.message))

    const click = name => page.getByRole('button', { name, exact: true }).click()
    const fill = (label, value) => page.getByLabel(label, { exact: true }).fill(value)
    const username = 'p11_' + width + '_' + Date.now()

    await page.goto('http://127.0.0.1:5174/')
    await click('Create account')
    await fill('Your name', 'Phase Eleven Farmer')
    await fill('Username', username)
    await fill('Password', password)
    await click('Create my account')
    await page.getByRole('heading', { name: 'Your first farm belongs here', exact: true }).waitFor()
    await click('Add your first farm')

    await fill('Farm name', 'GMap Triangle Field')
    await fill('Crop', 'Cotton')
    await fill('Sowing date', '2026-06-15')

    // 1. Tile failure notice & attribution visibility check.
    await page.getByText('OpenStreetMap', { exact: false }).waitFor()
    await page.getByRole('status').filter({ hasText: 'could not load' }).waitFor()

    // 2. Explore mode: clicking inside map must add ZERO corners.
    await page.locator('.gmap-mode-banner').getByText('Explore mode', { exact: false }).waitFor()
    const canvas = page.locator('.map-canvas').first()
    await canvas.scrollIntoViewIfNeeded()
    const box = await canvas.boundingBox()
    for (const [rx, ry] of [
      [0.35, 0.4],
      [0.6, 0.55],
    ]) {
      if (width < 600) await page.touchscreen.tap(box.x + box.width * rx, box.y + box.height * ry)
      else await page.mouse.click(box.x + box.width * rx, box.y + box.height * ry)
    }
    assert.equal(await page.locator('.corner-list li').count(), 0)

    // 3. Manual corner entry (2 corners), then verify zoom, search, basemap switch preserve them.
    for (const [lon, lat] of [
      [75.0, 19.0],
      [75.002, 19.0],
    ]) {
      await fill('Longitude', String(lon))
      await fill('Latitude', String(lat))
      await click('Add corner')
    }
    assert.equal(await page.locator('.corner-list li').count(), 2)

    if (width > 600) {
      await click('Fit boundary')
      await page.waitForTimeout(150)
      const m0Fit = await page.locator('.corner-marker').nth(0).boundingBox()
      const m1Fit = await page.locator('.corner-marker').nth(1).boundingBox()
      const spanFit = Math.abs(m1Fit.x - m0Fit.x)
      assert.ok(spanFit > 50, `Expected fitted corners to be separated on screen (${spanFit})`)

      const freshBox = await canvas.boundingBox()
      await page.mouse.move(freshBox.x + freshBox.width / 2, freshBox.y + freshBox.height / 2)
      await page.mouse.wheel(0, 400)
      await page.waitForTimeout(400)
      const m0Out = await page.locator('.corner-marker').nth(0).boundingBox()
      const m1Out = await page.locator('.corner-marker').nth(1).boundingBox()
      const spanOut = Math.abs(m1Out.x - m0Out.x)
      assert.ok(spanOut < spanFit, `Expected mouse wheel out to shrink marker span (${spanFit} -> ${spanOut})`)

      await page.mouse.wheel(0, -400)
      await page.waitForTimeout(400)
      const m0In = await page.locator('.corner-marker').nth(0).boundingBox()
      const m1In = await page.locator('.corner-marker').nth(1).boundingBox()
      const spanIn = Math.abs(m1In.x - m0In.x)
      assert.ok(spanIn > spanOut, `Expected mouse wheel in to expand marker span (${spanOut} -> ${spanIn})`)
    }

    // Search preserves corners.
    const searchInput = page.getByPlaceholder('Search village, town or landmark')
    await searchInput.fill('Panvel')
    await searchInput.press('Enter')
    await page.getByRole('button', { name: 'Panvel, Maharashtra', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'Moved to Panvel' }).waitFor()
    assert.equal(await page.locator('.corner-list li').count(), 2)
    await click('Clear search')

    // Background switch (Street -> Satellite -> Satellite + Labels -> Street) preserves corners.
    const editorBasemap = page.getByRole('group', { name: 'Background map layer', exact: true })
    await editorBasemap.getByRole('button', { name: 'Satellite', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'Satellite background imagery could not load' }).waitFor()
    await page.getByText('Esri', { exact: false }).waitFor()
    assert.equal(await page.locator('.corner-list li').count(), 2)
    await editorBasemap.getByRole('button', { name: 'Satellite + Labels', exact: true }).click()
    assert.equal(await page.locator('.corner-list li').count(), 2)
    await editorBasemap.getByRole('button', { name: 'Street', exact: true }).click()

    // Fit boundary recenters map cleanly back on the corners.
    await click('Fit boundary')
    await page.waitForTimeout(150)

    // 4. Drawing mode: Add farm corners, Undo last corner, Cancel drawing restores 2-corner snapshot.
    await click('Add farm corners')
    await page.locator('.gmap-mode-banner.mode-drawing').waitFor()
    const freshBox = await canvas.boundingBox()
    for (const [rx, ry] of [
      [0.45, 0.3],
      [0.55, 0.35],
    ]) {
      if (width < 600) await page.touchscreen.tap(freshBox.x + freshBox.width * rx, freshBox.y + freshBox.height * ry)
      else await page.mouse.click(freshBox.x + freshBox.width * rx, freshBox.y + freshBox.height * ry)
    }
    assert.equal(await page.locator('.corner-list li').count(), 4)
    await click('Undo last corner')
    assert.equal(await page.locator('.corner-list li').count(), 3)
    await click('Cancel drawing')
    assert.equal(await page.locator('.corner-list li').count(), 2)
    await page.locator('.gmap-mode-banner.mode-explore').waitFor()

    // Clicking map again in Explore mode after Cancel adds zero corners.
    if (width < 600) await page.touchscreen.tap(freshBox.x + freshBox.width * 0.5, freshBox.y + freshBox.height * 0.35)
    else await page.mouse.click(freshBox.x + freshBox.width * 0.5, freshBox.y + freshBox.height * 0.35)
    assert.equal(await page.locator('.corner-list li').count(), 2)

    // Add 3rd corner intentionally -> Finish drawing -> returns to Explore mode (clicks ignored).
    await click('Add farm corners')
    if (width < 600) await page.touchscreen.tap(freshBox.x + freshBox.width * 0.5, freshBox.y + freshBox.height * 0.25)
    else await page.mouse.click(freshBox.x + freshBox.width * 0.5, freshBox.y + freshBox.height * 0.25)
    assert.equal(await page.locator('.corner-list li').count(), 3)
    await click('Finish drawing')
    await page.locator('.gmap-mode-banner.mode-explore').waitFor()
    if (width < 600) await page.touchscreen.tap(freshBox.x + freshBox.width * 0.2, freshBox.y + freshBox.height * 0.2)
    else await page.mouse.click(freshBox.x + freshBox.width * 0.2, freshBox.y + freshBox.height * 0.2)
    assert.equal(await page.locator('.corner-list li').count(), 3)

    if (width > 600) {
      // Corner markers are locked in Explore mode, draggable only in Edit boundary mode.
      const beforeLocked = await page.locator('.corner-list li').first().innerText()
      const mFirst = await page.locator('.corner-marker').first().boundingBox()
      await page.mouse.move(mFirst.x + 14, mFirst.y + 14)
      await page.mouse.down()
      await page.mouse.move(mFirst.x + 28, mFirst.y + 14, { steps: 5 })
      await page.mouse.up()
      assert.equal(await page.locator('.corner-list li').first().innerText(), beforeLocked)

      await click('Edit boundary')
      await page.locator('.gmap-mode-banner.mode-editing_corners').waitFor()
      const mEdit = await page.locator('.corner-marker').first().boundingBox()
      await page.mouse.move(mEdit.x + 14, mEdit.y + 14)
      await page.mouse.down()
      await page.mouse.move(mEdit.x + 24, mEdit.y + 14, { steps: 5 })
      await page.mouse.up()
      assert.notEqual(await page.locator('.corner-list li').first().innerText(), beforeLocked)
      await click('Finish editing corners')
    }

    // 5. Save valid 3-corner triangle boundary cleanly.
    await assertMapTouchTargets(page)
    await click('Calculate area')
    await page.getByText('Boundary checked', { exact: false }).waitFor()
    await click('Save farm')
    await page.getByRole('heading', { name: 'GMap Triangle Field', exact: true }).waitFor()

    // 6. Test missing data and network failure messages on satellite panel.
    await fill('From date', '2025-01-01')
    await fill('To date', '2025-01-10')
    await click('Get satellite image')
    await page.getByText('No clear observation available', { exact: false }).waitFor()

    await fill('From date', '2025-02-01')
    await fill('To date', '2025-02-10')
    await click('Get satellite image')
    await page.getByText('Satellite retrieval failed', { exact: false }).waitFor()
    await page.getByRole('button', { name: 'Try again', exact: true }).waitFor()

    // 7. Request baseline & latest windows so Satellite overlays + Inspection Zones render cleanly.
    await fill('From date', '2026-11-15')
    await fill('To date', '2026-11-25')
    await click('Get satellite image')
    await page.locator('.sat-meta-bar').getByText('2026-11-20', { exact: true }).waitFor()

    await fill('From date', '2026-12-01')
    await fill('To date', '2026-12-18')
    await click('Get satellite image')
    await page.locator('.sat-meta-bar').getByText('2026-12-14', { exact: true }).waitFor()

    // Verify Date-vs-Date Baseline NDVI swipe compare selector in Compare mode.
    await click('Compare')
    const compareLeftSelect = page.getByLabel('Compare against', { exact: true })
    await compareLeftSelect.waitFor()
    const baselineOptionVal = await compareLeftSelect.locator('option').nth(1).getAttribute('value')
    await compareLeftSelect.selectOption(baselineOptionVal)
    await page.locator('.sat-badge-left').getByText('Baseline NDVI (2026-11-20)', { exact: true }).waitFor()
    await compareLeftSelect.selectOption('visible')

    // Switch analysis view to Inspect so single-overlay opacity is directly visible.
    await click('Inspect')
    const satBasemap = page.getByRole('group', { name: 'Background map', exact: true })
    await satBasemap.getByRole('button', { name: 'Satellite + Labels', exact: true }).click()

    const showOverlay = page.getByLabel('Show overlay', { exact: true })
    await showOverlay.uncheck()
    await page.getByText('Crop overlay hidden', { exact: false }).waitFor()
    const hiddenOpacity = await page.locator('.sat-pixel-layer').last().evaluate(el => getComputedStyle(el).opacity)
    assert.equal(hiddenOpacity, '0')

    await showOverlay.check()
    const opacityRange = page.getByLabel('Overlay opacity', { exact: true })
    await opacityRange.fill('50')
    await opacityRange.dispatchEvent('change')
    const midOpacity = await page.locator('.sat-pixel-layer').last().evaluate(el => Number(getComputedStyle(el).opacity))
    assert.ok(midOpacity >= 0.45 && midOpacity <= 0.55, `Expected ~0.5 opacity, got ${midOpacity}`)

    // Verify layer metadata & provenance banner.
    const layerMeta = page.getByLabel('Selected overlay details', { exact: true })
    await layerMeta.waitFor()
    const metaText = await layerMeta.innerText()
    assert.match(metaText, /Sentinel-2 Optical/)
    assert.match(metaText, /2026-12-14/)
    assert.match(metaText, /10 m/)
    assert.match(metaText, /Clouds, cloud shadows & invalid pixels masked/i)
    await page.getByLabel('Greenness and coverage legend', { exact: true }).getByText('Cloud / unknown (excluded)', { exact: true }).waitFor()

    const provenance = page.getByLabel('Source contribution summary', { exact: true })
    await provenance.waitFor()
    const provText = await provenance.innerText()
    assert.match(provText, /Contributing satellites:.*Sentinel-2.*Sentinel-1/s)
    assert.match(provText, /Excluded from analysis:.*Resourcesat-2A LISS-IV.*EnMAP Hyperspectral/s)
    assert.match(provText, /Four-source fusion is inactive/)

    // Verify separated Zones background + priority overlay visibility + opacity + printable walk sheet.
    const zonesBg = page.getByRole('group', { name: 'Zones background map', exact: true })
    await zonesBg.waitFor()
    await zonesBg.getByRole('button', { name: 'Satellite + Labels', exact: true }).click()
    const showPriority = page.getByLabel('Show priority zone overlays', { exact: true })
    await showPriority.uncheck()
    await showPriority.check()
    const zoneOpacity = page.getByLabel('Zone opacity', { exact: true })
    await zoneOpacity.fill('40')
    await page.getByRole('button', { name: 'Print walk sheet', exact: true }).waitFor()
    assert.ok((await page.locator('.print-walk-sheet tbody tr').count()) >= 1)

    await assertMapTouchTargets(page)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (width < 600) {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 392), true, 'Mobile width must stay within 390px without zooming out')
    }

    // Verify Research Lab local GeoTIFF upload in Profile tab (isolated from farmer flow).
    if (process.env.LAB_TIF_PATH) {
      await page.getByRole('tab', { name: /Profile/i }).click()
      await page.getByText('Research Lab · Local GeoTIFF / ENVI Hyperspectral Analyzer', { exact: true }).click()
      await page.getByLabel('GeoTIFF raster (.tif)', { exact: true }).setInputFiles(process.env.LAB_TIF_PATH)
      await click('Analyze GeoTIFF')
      await page.getByText('NDVI median', { exact: false }).waitFor()
      await page.getByText('PCA variance:', { exact: false }).waitFor()
      await page.getByRole('tab', { name: /My Farm/i }).click()
    }

    await page.screenshot({ path: 'test-results/phase11-map-' + width + '.png', fullPage: true })

    await context.close()
    console.log(`${width} × ${height}: Map Explore/Add/Undo/Cancel/Finish/Edit, wheel zoom, triangle save, overlays & provenance passed`)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
