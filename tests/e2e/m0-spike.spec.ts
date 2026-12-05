import { test, expect } from '@playwright/test'

test('Start Run navigates to RunScene via __ui.click', async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => (window as any).game !== undefined, { timeout: 30_000 })

  // BootScene waits on webfonts + a 500ms timer before MetaScene builds its
  // buttons, so poll until the Start Run entry registers — a click while it's
  // absent just returns { ok: false } and is harmless.
  const res = await page.evaluate(async () => {
    for (let i = 0; i < 100; i++) {
      const r = (window as any).__ui.click('MetaScene.button.start-run')
      if (r.ok) return r
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    return { ok: false, reason: 'never-registered' }
  })
  expect(res).toEqual({ ok: true })

  await page.waitForFunction(() => (window as any).game.scene.isActive('RunScene'))
})
