// The browser smoke test: serves the production build (dist/, built first with
// `npm run build`) and plays it in Chromium the way a person would, through the
// page alone: the start menu loads, START GAME reaches a fight, the player
// attacks and walks right, and an enemy lands a hit. It also opens the Forge.
// Any uncaught page error fails it.
//
//   npm run build && npm run smoke
//   BASE_PATH=/fight-forge/ npm run build && BASE_PATH=/fight-forge/ npm run smoke   (as on GitHub Pages)
//   npm run smoke -- --headed
//
// Needs Playwright's Chromium (npx playwright install chromium).

import { chromium, type Page } from 'playwright'
import { preview } from 'vite'

const headed = process.argv.includes('--headed')
// Headless Chromium draws with software WebGL, so the game runs slowly; give it time.
const FIGHT_TIMEOUT = 90_000

const server = await preview({ logLevel: 'error', preview: { port: 4299, strictPort: true } })
const url = server.resolvedUrls?.local[0] ?? 'http://localhost:4299/'
const browser = await chromium.launch(headed ? { headless: false } : { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] })
const errors: string[] = []

const step = async (name: string, run: () => Promise<void>) => {
  const t = Date.now()
  await run()
  if (errors.length) throw new Error(`page error during "${name}": ${errors.join('; ')}`)
  console.log(`  ✓ ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`)
}

/** The HUD's "HEALTH: 87/100" for player 1, or null while it isn't shown. */
const health = (page: Page) =>
  page.evaluate(() => {
    const m = /HEALTH: (\d+)\/(\d+)/.exec(document.body.innerText)
    return m ? { now: Number(m[1]), max: Number(m[2]) } : null
  })

let code = 0
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(`  (console) ${m.text()}`)
  })
  console.log(`Smoke test at ${url}`)

  await step('the start menu loads', async () => {
    await page.goto(url)
    await page.getByRole('button', { name: 'START GAME' }).waitFor({ timeout: 30_000 })
  })

  await step('the Forge opens and closes', async () => {
    await page.getByRole('button', { name: /FORGE/ }).click()
    await page.getByRole('button', { name: 'START GAME' }).waitFor({ state: 'detached', timeout: 30_000 })
    await page.getByText('FORGE', { exact: true }).waitFor({ timeout: 30_000 })
    await page.goto(url)
    await page.getByRole('button', { name: 'START GAME' }).waitFor({ timeout: 30_000 })
  })

  await step('START GAME reaches a fight', async () => {
    await page.getByRole('button', { name: 'START GAME' }).click()
    await page.waitForFunction(() => /HEALTH: \d+\/\d+/.test(document.body.innerText) && document.querySelector('canvas'), null, {
      timeout: 60_000,
    })
  })

  await step('the player attacks, walks in and takes a hit', async () => {
    const start = await health(page)
    if (!start) throw new Error('no health readout')
    const canvas = page.locator('canvas').first()
    await canvas.click({ position: { x: 640, y: 360 } }).catch(() => {}) // focus the game; a click is also an attack
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('j')
      await page.waitForTimeout(200)
    }
    const deadline = Date.now() + FIGHT_TIMEOUT
    // Walk right in short bursts until an enemy reaches the player and hits.
    while (Date.now() < deadline) {
      const h = await health(page)
      if (h && h.now < start.max) return
      await page.keyboard.down('d')
      await page.waitForTimeout(600)
      await page.keyboard.up('d')
      await page.waitForTimeout(1400)
      if (errors.length) return
    }
    throw new Error(`no enemy hit the player within ${FIGHT_TIMEOUT / 1000} s`)
  })

  console.log('Smoke test passed')
} catch (e) {
  console.error(`Smoke test FAILED: ${e instanceof Error ? e.message : e}`)
  code = 1
} finally {
  await browser.close()
  await new Promise<void>((done) => server.httpServer.close(() => done()))
}
process.exit(code)
