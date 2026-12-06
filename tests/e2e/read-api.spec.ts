import { test, expect } from '@playwright/test'

test('read API returns game state as JSON', async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => (window as any).game !== undefined, { timeout: 30_000 })

  // BootScene waits ~500ms before MetaScene builds its widgets, so poll until
  // the header-gold entry registers (same pattern as m0-spike).
  const res = await page.evaluate(async () => {
    for (let i = 0; i < 100; i++) {
      const g = window.__ui.get('MetaScene.text.header-gold')
      if (g?.text) return { g, gen: window.__ui.generation }
      await new Promise((r) => setTimeout(r, 100))
    }
    return { g: null, gen: window.__ui.generation }
  })
  expect(res.g).not.toBeNull()
  expect(res.g.text).toMatch(/ gold$/)

  const before = res.gen

  // Snapshot is the JSON-safe shape (no Phaser objects / functions leaked).
  const snap = await page.evaluate(() => window.__ui.snapshot())
  expect(Array.isArray(snap)).toBe(true)
  expect(snap.some((e) => e.id === 'MetaScene.text.header-gold')).toBe(true)
  const shape = snap[0]
  expect([...Object.keys(shape)]).not.toContain('invoke')
  expect([...Object.keys(shape)]).not.toContain('on')

  // A state change bumps generation and is observable through the read API.
  // Switching to the Automation tab builds its panel (new registrations),
  // which the registry surfaces via a generation bump.
  const genAfterTab = await page.evaluate(() => {
    const start = window.__ui.generation
    window.__ui.click('MetaScene.button.automation')
    const after = window.__ui.generation
    return { start, after, gold: window.__ui.get('MetaScene.text.header-gold')?.text }
  })
  expect(genAfterTab.after).toBeGreaterThan(genAfterTab.start)
  expect(genAfterTab.gold).toMatch(/ gold$/)

  // Unknown ids resolve to null.
  expect(await page.evaluate(() => window.__ui.get('does-not-exist'))).toBeNull()
})
