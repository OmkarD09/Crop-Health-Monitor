import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
try {
  for (const width of [1366, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname
      return route.fulfill({ json: path === '/api/auth/me'
        ? { id: 'search-test', username: 'test', display_name: 'Test Farmer', preferred_language: 'en' }
        : { items: [], total: 0 } })
    })
    await page.route('https://tile.openstreetmap.org/**', route => route.abort())
    await page.route('https://server.arcgisonline.com/**', route => route.abort())
    await page.route('https://photon.komoot.io/api/**', route => {
      const q = new URL(route.request().url()).searchParams.get('q')
      if (q === 'failure') return route.abort()
      return route.fulfill({ json: { features: q === 'missing' ? [] : [{ geometry: { coordinates: [73.11, 18.99] }, properties: { name: 'Panvel', state: 'Maharashtra' } }] } })
    })
    await page.goto('http://127.0.0.1:5174/')
    await page.getByRole('button', { name: 'Add your first farm', exact: true }).click()
    const search = page.getByPlaceholder('Search village, town or landmark')
    await search.fill('Panvel')
    await search.press('Enter')
    await page.getByRole('button', { name: 'Panvel, Maharashtra', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'Moved to Panvel' }).waitFor()
    assert.equal(await page.locator('.corner-list li').count(), 0)
    await search.fill('missing')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'No places found' }).waitFor()
    await search.fill('failure')
    await search.press('Enter')
    await page.getByRole('status').filter({ hasText: 'Search could not connect' }).waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await page.close()
  }
  console.log('Location search passed on desktop and mobile: selection, Enter, no results and network failure.')
} finally { await browser.close() }
