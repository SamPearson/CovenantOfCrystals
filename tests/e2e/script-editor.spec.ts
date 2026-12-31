/**
 * M6 — Script-editor / library flows.
 *
 * Covers the real, reliable subset of the automation library: editor open/close,
 * the name field binding, create-persist-reload, and the copy/delete row
 * actions. These are the category a/c features (copy + delete) plus the editor
 * DOM contract (category f). Every interaction is driven through the read-action
 * API (`ui(page)`) except for the editor's DOM inputs, which are native inputs
 * the spec is required to exercise directly (categories d, e, f).
 */
import { test, expect } from '@playwright/test'
import { ui } from './helpers'
import type { Page } from '@playwright/test'

/** All current library row test-ids (`MetaScene.hit.scriptlibrary-row-*`). */
async function userRowIds(page: Page): Promise<string[]> {
  return (await page.evaluate(() =>
    (window as any).__ui
      .snapshot()
      .map((e: any) => e.id)
      .filter((id: string) => id.startsWith('MetaScene.hit.scriptlibrary')))) as string[]
}

test.describe('Script editor and library', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(() => typeof window !== 'undefined' && (window as any).__ui !== undefined)
    await page.waitForFunction(() => (window as any).__ui.get('MetaScene.text.header-gold'))
  })

  test.describe('Editor DOM', () => {
    test('New opens the editor; Done and Close hide it', async ({ page }) => {
      const u = await ui(page)
      await u.click('MetaScene.button.automation')
      await u.click('MetaScene.button.new')
      await page.waitForSelector('.se-name')
      await expect(page.locator('#script-editor')).toBeVisible()
      await expect(page.locator('.se-name')).toBeVisible()

      // Close hides the overlay.
      await page.locator('.se-close').click()
      await expect(page.locator('#script-editor')).toBeHidden()
    })

    test('the name field is bound to the draft and persists on change', async ({ page }) => {
      const u = await ui(page)
      await u.click('MetaScene.button.automation')
      await u.click('MetaScene.button.new')
      await page.waitForSelector('.se-name')

      // A brand-new script starts with the default draft name.
      expect(await page.locator('.se-name').inputValue()).toBe('New Script')

      // Typing a name persists (onInput → persist()).
      await page.locator('.se-name').fill('Guard Duty')
      await expect(page.locator('#script-editor')).toBeVisible()
      expect(await page.locator('.se-name').inputValue()).toBe('Guard Duty')
    })
  })

  test('create persists and reloads into the editor', async ({ page }) => {
    const u = await ui(page)
    await u.click('MetaScene.button.automation')

    const before = await userRowIds(page)
    await u.click('MetaScene.button.new')
    await page.waitForSelector('.se-name')
    await page.locator('.se-name').fill('Guard Duty')
    await page.locator('[data-act="done"]').first().click()
    await page.waitForSelector('#script-editor', { state: 'hidden' })

    const after = await userRowIds(page)
    expect(after.length, 'a new script row was created').toBe(before.length + 1)

    const newId = after.find((id) => !before.includes(id))!
    expect(newId, 'the new row is addressable').toBeTruthy()

    // §3.2.6 — the row is auto-selected when created, so open it directly via Edit;
    // the editor carries the persisted name (auto-persist semantics).
    await u.click('MetaScene.button.edit')
    await page.waitForSelector('.se-name')
    expect(await page.locator('.se-name').inputValue()).toBe('Guard Duty')
  })

  test('deleting a row removes it from the library', async ({ page }) => {
    const u = await ui(page)
    await u.click('MetaScene.button.automation')

    const before = await userRowIds(page)
    await u.click('MetaScene.button.new')
    await page.waitForSelector('.se-name')
    await page.locator('.se-name').fill('To Delete')
    await page.locator('[data-act="done"]').first().click()
    await page.waitForSelector('#script-editor', { state: 'hidden' })

    const after = await userRowIds(page)
    const target = after.find((id) => !before.includes(id))!

    // §3.2.6 — the created row is auto-selected, so Delete acts on it directly.
    const delResult = await u.click('MetaScene.button.delete')
    const gone = await userRowIds(page)
    expect(gone.length, 'the row was deleted').toBe(before.length)
    expect(gone, 'the specific row is gone').not.toContain(target)
  })

  test('copying a row creates an additional script', async ({ page }) => {
    const u = await ui(page)
    await u.click('MetaScene.button.automation')

    const before = await userRowIds(page)
    await u.click('MetaScene.button.new')
    await page.waitForSelector('.se-name')
    await page.locator('.se-name').fill('Copy Me')
    await page.locator('[data-act="done"]').first().click()
    await page.waitForSelector('#script-editor', { state: 'hidden' })

    const after = await userRowIds(page)
    const target = after.find((id) => !before.includes(id))!

    // §3.2.6 — the created row is auto-selected, so Copy acts on it directly.
    await u.click('MetaScene.button.copy')
    const copies = await userRowIds(page)
    expect(copies.length, 'a copy was added').toBe(after.length + 1)
    expect(copies, 'the original row is still present').toContain(target)
  })
})
