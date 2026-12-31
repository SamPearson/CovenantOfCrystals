import { test, expect } from '@playwright/test'

// M3 — Meta-drive end-to-end: drive MetaScene → Profiles → Party → Start Run
// → Exit entirely through the read-action API, with zero canvas clicks. The API
// is the only interface tests are allowed to touch. The run uses the default
// fresh profile (empty party), so Start Run loads RunScene and Exit returns
// straight back to MetaScene.

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

test('meta-drive drives the menu through the API with zero canvas clicks', async ({ page }) => {
  // BootScene waits 500ms before handing off to MetaScene.
  await page.goto('/')
  await page.waitForFunction(() => typeof window !== 'undefined' && (window as any).__ui !== undefined)
  await page.waitForFunction(() => window.__ui.get('MetaScene.text.header-gold'))

  // --- Read state via the M2 API contract before touching anything. ---
  const headerGold = await page.evaluate(async () => (window as any).__ui.get('MetaScene.text.header-gold'))
  expect(headerGold).toBeTruthy()
  expect(headerGold.kind).toBe('text')
  expect(headerGold.text).toMatch(/gold$/)
  const goldBefore = headerGold.text

  // --- Select 'Party' from the Tavern dropdown. ---
  const party = await page.evaluate(async () => (window as any).__ui.select('MetaScene.dropdown.tavern', 'Party'))
  expect(party?.ok).toBe(true)
  const afterParty = await page.evaluate(async () => (window as any).__ui.generation)
  expect(afterParty).toBeGreaterThan(0)

  // --- Read the gold label again to prove the read-action API is live. ---
  const goldMid = (await page.evaluate(async () => (window as any).__ui.get('MetaScene.text.header-gold'))).text
  expect(goldMid).toMatch(/gold$/)
  expect(goldMid).toBe(goldBefore)

  // --- Drive the "New Profile" dialog open (task 4). ---
  const openNewProfile = await page.evaluate(async () => (window as any).__ui.click('MetaScene.button.new-profile'))
  expect(openNewProfile?.ok).toBe(true)

  // The new-profile field registers only once the dialog opens.
  await page.waitForFunction(() => {
    if (!window.__ui) return false
    try {
      return !!(window.__ui.get('profile-panel.text.new-profile') as any)
    } catch {
      return false
    }
  })

  // --- Set a value into the game's DOM text input (task 4). ---
  const setNewProfile = await page.evaluate(async () => (window as any).__ui.setText('profile-panel.text.new-profile', 'AutomationTest'))
  expect(setNewProfile?.ok).toBe(true)

  // --- Return to the Boxes tab via the Tavern dropdown. ---
  const toBoxes = await page.evaluate(async () => (window as any).__ui.select('MetaScene.dropdown.tavern', 'Boxes'))
  expect(toBoxes?.ok).toBe(true)

  // --- Start a run. ---
  const startRun = await page.evaluate(async () => (window as any).__ui.click('MetaScene.button.start-run'))
  expect(startRun?.ok).toBe(true)

  await page.waitForFunction(() => {
    if (!window.__ui) return false
    try {
      const btn = window.__ui.get('RunScene.button.exit')
      return !!btn && (btn as any).kind === 'button'
    } catch {
      return false
    }
  })

  // --- Exit the run back to MetaScene. ---
  const exitRun = await page.evaluate(async () => (window as any).__ui.click('RunScene.button.exit'))
  expect(exitRun?.ok).toBe(true)
  await wait(500)

  // Back at the tavern; the scene teardown swept MetaScene's registry, so the
  // generation must have advanced with it.
  const afterExit = await page.evaluate(async () => (window as any).__ui.generation)
  expect(afterExit).toBeGreaterThan(afterParty)
  await page.waitForFunction(() => {
    if (!window.__ui) return false
    try {
      return !!(window.__ui.get('MetaScene.dropdown.tavern') as any)
    } catch {
      return false
    }
  })
})
