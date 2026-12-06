import type { Page } from '@playwright/test'

/**
 * Read-action API wrapper used by every E2E spec.
 *
 * All spec interaction with the game goes through `window.__ui` (see
 * src/main.ts) via this wrapper — no `page.mouse.*`, no `page.click(`, and
 * no bare coordinates. Tests drive the game through the registry, never the
 * canvas.
 *
 * Every accessor returns the structured JSON the API produces:
 *   - get(id): UiSnapshotEntry | null
 *   - text(id): string | null (convenience for text entries)
 *   - click/setChecked/select/setText: { ok: boolean; reason?: string } | null
 *   - snapshot(): UiSnapshotEntry[]
 * `generation` is a live getter on `window.__ui`.
 *
 * Scene teardown sweeps a scene's registry, so IDs are only valid while their
 * scene is live — re-query (`get`/`snapshot`) after a transition, never hold an
 * ID across one.
 */
export function ui(page: Page) {
  return {
    click: (id: string) => page.evaluate((i) => (window as any).__ui.click(i), id),
    setChecked: (id: string, value: boolean) =>
      page.evaluate((args) => (window as any).__ui.setChecked(args.id, args.value), { id, value }),
    select: (id: string, optionLabel: string) =>
      page.evaluate((args) => (window as any).__ui.select(args.id, args.optionLabel), { id, optionLabel }),
    setText: (id: string, value: string) =>
      page.evaluate((args) => (window as any).__ui.setText(args.id, args.value), { id, value }),
    get: (id: string) => page.evaluate((i) => (window as any).__ui.get(i), id),
    text: (id: string) => page.evaluate((i) => (window as any).__ui.get(i)?.text ?? null, id),
    snapshot: () => page.evaluate(() => (window as any).__ui.snapshot()),
    generation: () => page.evaluate(() => (window as any).__ui.generation),
    waitForGenerationAbove: async (n: number) => {
      await page.waitForFunction((min) => (window as any).__ui.generation > min, n)
    },
  }
}
