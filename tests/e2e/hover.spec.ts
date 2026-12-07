import {
  test,
  expect,
  type Page,
  type PlaywrightTestArgs,
} from '@playwright/test'

test.describe('Bounds + visibility + hover', () => {
  test.beforeEach(async ({ page }: PlaywrightTestArgs) => {
    await page.goto('/')
    await page.waitForFunction(() => !!window.__ui)
  })

  const cssBounds = async (
    page: Page,
    id: string,
  ): Promise<{ x: number; y: number; w: number; h: number }> => {
    return await page.evaluate((id: string) => {
      const b = (window as any).__ui.cssBounds(id)
      if (!b) throw new Error(`cssBounds(${id}) is null`)
      return b
    }, id)
  }

  const findButtonId = async (
    page: Page,
    needle: string,
  ): Promise<string | null> => {
    const entries: Array<{ kind?: string; label?: string }> = await page.evaluate(() => (window as any).__ui.snapshot())
    const hit = entries.find(
      (e) => e?.kind === 'button' && String(e.label ?? '').toLowerCase().includes(needle),
    )
    return hit?.id ?? null
  }

  const hover = async (page: Page, id: string): Promise<void> => {
    const b = await cssBounds(page, id)
    await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2)
  }

  test('bounds() is a valid rectangle inside the playfield', async ({ page }: PlaywrightTestArgs) => {
    const id = 'MetaScene.text.header-gold'
    await page.waitForFunction((id) => !!window.__ui.get(id), id)
    const entry: { kind?: string; bounds?: { x: number; y: number; w: number; h: number } } =
      await page.evaluate((id) => (window as any).__ui.get(id), id)
    expect(entry.kind).toBe('text')
    const b = entry.bounds
    expect(b).toBeDefined()
    expect(typeof b!.x).toBe('number')
    expect(typeof b!.y).toBe('number')
    expect(typeof b!.w).toBe('number')
    expect(typeof b!.h).toBe('number')
    expect(b!.x).toBeGreaterThanOrEqual(0)
    expect(b!.y).toBeGreaterThanOrEqual(0)
    expect(b!.x + b!.w).toBeLessThanOrEqual(960)
    expect(b!.y + b!.h).toBeLessThanOrEqual(540)
  })

  test('cssBounds() tracks the canvas viewport', async ({ page }: PlaywrightTestArgs) => {
    const id = 'MetaScene.text.header-gold'
    await page.waitForFunction((id) => !!window.__ui.get(id), id)
    const first = await cssBounds(page, id)
    expect(first.x).toBeGreaterThan(0)
    expect(first.y).toBeGreaterThan(0)

    await page.setViewportSize({ width: 1200, height: 700 })
    await page.waitForTimeout(100)
    const second = await cssBounds(page, id)
    // Same world-space bounds, different viewport placement (proves no caching).
    expect(second.x).not.toBe(first.x)
    expect(second.x).toBeLessThan(1200)
    expect(second.y).toBeLessThan(700)

    await page.setViewportSize({ width: 1000, height: 600 })
  })

  test('pointer input drives a scene tooltip', async ({ page }: PlaywrightTestArgs) => {
    // The default Boxes tab shows character cells, each with a tooltip attached
    // via attachTooltip on pointerover. Wait for a live cell, hover it, and
    // confirm the scene surfaces the tooltip after the hover delay.
    await page.waitForFunction(() =>
      (window as any).__ui.snapshot().some((e: any) => String(e.label ?? '').includes('boxes.cell')),
    )
    const cellId = await page.evaluate(() => {
      const snap: any[] = (window as any).__ui.snapshot()
      const hit = snap.find(
        (e) => e?.kind === 'hit' && String(e.label ?? '').includes('boxes.cell'),
      )
      return hit?.id ?? null
    })
    if (!cellId) throw new Error('no boxes cell found')
    await page.waitForFunction((id) => !!window.__ui.get(id), cellId)

    await hover(page, cellId)
    // Tooltip has a hover delay (150ms) — poll for it to appear.
    await page.waitForFunction(() => (window as any).__ui.tooltip()?.length > 0)
    const shown = await page.evaluate(() => (window as any).__ui.tooltip())
    expect(shown.length).toBeGreaterThan(0)

    // Move away → hideTooltip clears the active tooltip.
    await page.mouse.move(10, 10)
    await page.waitForFunction(() => !window.__ui.tooltip())
  })
})
