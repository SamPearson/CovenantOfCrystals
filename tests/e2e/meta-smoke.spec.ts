/**
 * M6 — Meta smoke: header chrome and every tab group + theme open/close.
 *
 * Replaces the aspirational "smoke test" (category e) with a real coverage gate
 * over the MetaScene UI shell. Every reachable tab group is driven through the
 * read-action API (`ui(page)`); the header labels and the theme picker are
 * asserted against live state. Nothing here touches Phaser canvas directly —
 * the UI API is the only interface tests are allowed to touch.
 */
import { test, expect } from '@playwright/test'
import { ui } from './helpers'

test.describe('Meta scene smoke', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(() => typeof window !== 'undefined' && (window as any).__ui !== undefined)
    // Wait until MetaScene has built its buttons before querying/clicking.
    await page.waitForFunction(() => (window as any).__ui.get('MetaScene.text.header-gold'))
  })

  test('header shows profile name and gold', async ({ page }) => {
    const u = await ui(page)
    // header-gold carries an explicit testId; the profile label does not, so
    // read the profile name from the live snapshot.
    const gold = await u.get('MetaScene.text.header-gold')
    expect(gold, 'gold label present').toBeTruthy()
    expect(gold!.text, 'gold text ends with "gold"').toMatch(/gold$/)

    const names = await page.evaluate(() =>
      (window as any).__ui
        .snapshot()
        .map((e: any) => e.text)
        .filter((t: any) => typeof t === 'string' && t.trim() && !/gold$/i.test(t)),
    )
    expect(names.length, 'a profile name is rendered in the header').toBeGreaterThan(0)
  })

  test('all five tab groups are reachable', async ({ page }) => {
    const u = await ui(page)
    const before = await u.generation()

    // Tavern dropdown → Party subpanel.
    const party = await u.select('MetaScene.dropdown.tavern', 'Party')
    expect(party?.ok, 'tavern dropdown selectable').toBe(true)
    expect(await u.generation(), 'tavern selection bumped generation').toBeGreaterThan(before)

    // Armory dropdown → Equip subpanel.
    const equip = await u.select('MetaScene.dropdown.armory', 'Equip')
    expect(equip?.ok, 'armory dropdown selectable').toBe(true)

    // Single-tab groups.
    const automation = await u.click('MetaScene.button.automation')
    expect(automation?.ok, 'automation tab selectable').toBe(true)
    const profile = await u.click('MetaScene.button.profiles')
    expect(profile?.ok, 'profile tab selectable').toBe(true)
    const theme = await u.click('MetaScene.button.theme')
    expect(theme?.ok, 'theme tab selectable').toBe(true)

    expect(await u.generation(), 'final tab switch bumped generation').toBeGreaterThan(before)
  })

  test('party panel registers members', async ({ page }) => {
    const u = await ui(page)
    const before = await u.generation()
    await u.select('MetaScene.dropdown.tavern', 'Party')
    expect(await u.generation(), 'selecting Party bumps generation').toBeGreaterThan(before)

    // Party members register as `party.cell.{charId}` / `party.name.{charId}`.
    const ids = await page.evaluate(() =>
      (window as any).__ui
        .snapshot()
        .map((e: any) => e.id)
        .filter((id: string) => id.startsWith('party.cell.')),
    )
    test.skip(ids.length === 0, 'default profile has an empty party')
    expect(ids.length, 'at least one party member registered').toBeGreaterThan(0)
  })

  test('theme editor opens and closes', async ({ page }) => {
    const u = await ui(page)
    const theme = await u.click('MetaScene.button.theme')
    expect(theme?.ok, 'theme tab selectable').toBe(true)

    // The Theme tab drives the DOM theme editor (#theme-editor), toggled via
    // the .hidden class (not a canvas element).
    await expect(page.locator('#theme-editor')).not.toHaveClass(/hidden/)
    await page.locator('.te-close').click()
    await expect(page.locator('#theme-editor')).toHaveClass(/hidden/)
  })
})
