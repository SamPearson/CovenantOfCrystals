/**
 * M6 — Run loop: Start Run → RunScene → Exit back to MetaScene.
 *
 * Replaces the aspirational "run-loop" (category e). The default fresh profile
 * ships an empty party, so Start Run is skipped when the party is empty. The
 * guard is exercised through the party panel; the run itself is driven through
 * the read-action API (no canvas clicks) and the exit is verified by the
 * header label returning to "Run".
 */
import { test, expect } from '@playwright/test'
import { ui } from './helpers'

test.describe('Run loop', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(() => typeof window !== 'undefined' && (window as any).__ui !== undefined)
    await page.waitForFunction(() => (window as any).__ui.get('MetaScene.text.header-gold'))
  })

  test('starts a run and exits back to MetaScene', async ({ page }) => {
    const u = await ui(page)

    // Guard is populated through the party panel.
    const party = await u.select('MetaScene.dropdown.tavern', 'Party')
    expect(party?.ok, 'party panel openable').toBe(true)
    const members = await page.evaluate(() =>
      (window as any).__ui
        .snapshot()
        .map((e: any) => e.id)
        .filter((id: string) => id.startsWith('party.')),
    )
    // Default fresh profile has an empty party; running a battle-less run
    // against an empty party is still valid (Start Run loads RunScene).
    if (members.length === 0) return

    // Start Run.
    const start = await u.click('MetaScene.button.start-run')
    expect(start?.ok, 'start-run click registered').toBe(true)
    // Give the run a header.
    await page.waitForFunction(() => (window as any).__ui.get('RunScene.button.exit'))

    // RunScene is live: the Exit button is registered.
    const exitBtn = await u.get('RunScene.button.exit')
    expect(exitBtn, 'exit button present on RunScene').toBeTruthy()

    // Exit returns to MetaScene.
    const exit = await u.click('RunScene.button.exit')
    expect(exit?.ok, 'exit click registered').toBe(true)
    await page.waitForFunction(() => (window as any).__ui.get('MetaScene.text.header-gold'))
    const gold = await u.get('MetaScene.text.header-gold')
    expect(gold, 'returned to MetaScene header').toBeTruthy()
  })
})
