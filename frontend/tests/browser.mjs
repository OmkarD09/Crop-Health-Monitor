import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'

const preview = process.argv.includes('--preview')
const outage = process.argv.includes('--outage')
const previewUrl = ['Crop Health Monitor Previews', 'Preview']
  .map(folder => new URL('../../../' + folder + '/Field comparison.html', import.meta.url))
  .find(path => existsSync(path))

async function checkDashboard(page, width) {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const live = page.waitForResponse(r => r.url().endsWith('/api/health'))
  await page.goto('http://127.0.0.1:5174/status')
  assert.equal((await live).status(), outage ? 503 : 200)
  const heading = text => page.getByRole('heading', { name: text }).waitFor()
  await heading(outage ? 'Database unavailable' : 'All systems operational')
  const badges = () => page.locator('.badge').allTextContents()
  assert.deepEqual(await badges(), outage ? ['Running', 'Connected', 'Unavailable', 'Unknown']
    : ['Running', 'Connected', 'Connected', 'Available'])
  await page.screenshot({ path: 'test-results/' + (outage ? 'outage-' : 'status-') + width + '.png', fullPage: true })
  if (outage) return
  await page.locator('summary').first().press('Enter')
  await page.locator('details[open] p').waitFor()
  const retry = () => page.getByRole('button', { name: 'Check again' }).click()
  let resume
  const blocked = new Promise(resolve => { resume = resolve })
  await page.route('**/api/health', async route => {
    await blocked
    await route.fulfill({ status: 503, json: {
      status: 'unhealthy', database: 'connected', postgis: 'unavailable',
    } })
  }, { times: 1 })
  await retry()
  await heading('Checking services')
  resume()
  await heading('Spatial extension unavailable')
  assert.deepEqual(await badges(), ['Running', 'Connected', 'Connected', 'Unavailable'])
  await page.route('**/api/health', route => route.abort(), { times: 1 })
  await retry()
  await heading('Backend API unavailable')
  assert.deepEqual(await badges(), ['Running', 'Unavailable', 'Unknown', 'Unknown'])
  await retry()
  await heading('All systems operational')
  assert.deepEqual(errors, [])
}

async function checkPreview(page, width, mobile) {
  assert.ok(previewUrl, 'Extract the separate offline Preview folder alongside the project.')
  await page.goto(previewUrl.href)
  const slider = page.getByRole('slider')
  const position = async () => Number(await slider.getAttribute('aria-valuenow'))
  const plots = ['7.0%', '5.3%', '12.3%', '1.1%']
  assert.equal(await page.locator('#crop option').count(), plots.length)
  for (const [index, share] of plots.entries()) {
    await page.selectOption('#crop', { index })
    assert.ok((await page.textContent('#finding')).startsWith(share))
    for (const mode of ['Visible', 'Inspect', 'Compare']) {
      const button = page.getByRole('button', { name: mode, exact: true })
      await button.click()
      assert.equal(await button.getAttribute('aria-pressed'), 'true')
      assert.equal(await slider.isVisible(), mode === 'Compare')
    }
    await slider.press('Home')
    assert.equal(await position(), 0)
    await slider.press('End')
    assert.equal(await position(), 100)
    await slider.press('ArrowLeft')
    assert.equal(await position(), 95)
    await slider.scrollIntoViewIfNeeded()
    const box = await slider.boundingBox()
    const stage = await page.locator('#stage').boundingBox()
    const start = box.x + box.width / 2, y = box.y + box.height / 2
    const end = stage.x + stage.width * 0.47
    if (mobile) {
      const session = await page.context().newCDPSession(page)
      for (const [type, x] of [['touchStart', start], ['touchMove', end], ['touchEnd', end]]) {
        await session.send('Input.dispatchTouchEvent', {
          type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
        })
      }
      await session.detach()
    } else {
      await page.mouse.move(start, y)
      await page.mouse.down()
      await page.mouse.move(end, y, { steps: 5 })
      await page.mouse.up()
    }
    assert.ok(Math.abs(await position() - 47) <= 2, 'Divider stopped at ' + await position())
    if (index === 0) await page.screenshot({ path: 'test-results/preview-' + width + '.png', fullPage: true })
    await page.locator('#jump').click()
    assert.equal(await page.textContent('#rating'), 'Check first')
    assert.equal(await page.locator('#plot polyline').count(), 2)
    const pin = await page.locator('#pin').getAttribute('style')
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']) {
      await page.locator('#map').press(key)
      if (await page.locator('#pin').getAttribute('style') !== pin) break
    }
    assert.notEqual(await page.locator('#pin').getAttribute('style'), pin)
    const angle = await page.textContent('#angle')
    // Select a pixel marked as a deliberately excluded edge by the archived fixture.
    const edge = await page.evaluate(() => {
      const i = f.status.indexOf(1)
      return { x: geom.x + (i % f.w + .5) * geom.scale,
        y: geom.y + (Math.floor(i / f.w) + .5) * geom.scale }
    })
    await page.locator('#map').click({ position: edge })
    assert.match(await page.textContent('#hint'), /farther inside/)
    assert.equal(await page.textContent('#angle'), angle)
    console.log(width, await page.textContent('#field'), share, 'passed')
  }
}

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
try {
  for (const [width, height] of [[1366, 900], [390, 844]]) {
    const mobile = width < 600
    const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile })
    page.setDefaultTimeout(6500)
    if (preview) await checkPreview(page, width, mobile)
    else await checkDashboard(page, width)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    console.log(width, 'x', height, 'passed')
    await page.close()
  }
} finally {
  await browser.close()
}
