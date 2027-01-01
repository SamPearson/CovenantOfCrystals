/**
 * Combat-log review — end-to-end coverage for the three behaviours:
 *
 *  1. In-fight "Full Log" opens as a modal with visible content, PAUSES
 *     combat while open, and resumes when Closed.
 *  2. The end-of-run screen offers a fight selector listing every fight of
 *     the run (not just the last one).
 *  3. Picking a fight opens that fight's log with its entries rendered.
 *
 * Everything is driven through the read-action API (`window.__ui`) — the
 * only direct page access is reading private scene state (`paused`,
 * `pendingTask`, `battle.turnCount`) for assertions no registry entry
 * exposes.
 */
import { test, expect } from '@playwright/test'
import { ui } from './helpers'

interface BattleProbe {
  over: boolean
  paused: boolean
  pending: boolean
  turn: number
  entries: number
}

async function probeBattle(page: any): Promise<BattleProbe> {
  return page.evaluate(() => {
    const s = (window as any).game.scene.getScene('BattleScene')
    return {
      over: !!s.battle?.over,
      paused: s.paused === true,
      pending: s.pendingTask != null,
      turn: s.battle?.turnCount ?? 0,
      entries: s.battle?.logger.getEntries().length ?? 0,
    }
  })
}

/** Walks a scene's display list for a Text object containing `needle`. */
async function findSceneText(page: any, sceneKey: string, needle: string): Promise<string[]> {
  return page.evaluate(
    ([key, want]: [string, string]) => {
      const scene = (window as any).game.scene.getScene(key)
      const hits: string[] = []
      const walk = (node: any): void => {
        if (!node) return
        const kids = node.getChildren
          ? node.getChildren()
          : node.list
            ? node.list
            : node.children && node.children.list
              ? node.children.list
              : undefined
        if (kids) for (const k of kids) walk(k)
        if (node.type === 'Text' && typeof node.text === 'string' && node.text.includes(want)) {
          hits.push(node.text)
        }
      }
      walk(scene)
      return hits
    },
    [sceneKey, needle] as [string, string],
  )
}

async function enterTestBattle(page: any): Promise<void> {
  await page.evaluate(async () => {
    for (let i = 0; i < 100; i++) {
      const r = (window as any).__ui.click('MetaScene.button.test-battle')
      if (r && r.ok) return
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  })
  await page.waitForFunction(
    () => (window as any).game.scene.isActive('BattleScene'),
    { timeout: 30_000 },
  )
}

test.describe('Combat log review', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(
      () => typeof window !== 'undefined' && (window as any).__ui !== undefined,
    )
    await page.waitForFunction(() => (window as any).__ui.get('MetaScene.text.header-gold'))
  })

  test('in-fight Full Log shows entries, pauses combat, resumes on close', async ({ page }) => {
    const u = await ui(page)
    await enterTestBattle(page)

    // Fresh profiles default to manual actors; flip the party to Auto so the
    // battle drives itself (no-op if it is already auto).
    await u.click('BattleScene.button.party-manual')

    // Drive the battle until it is self-scheduling turn tasks: click Defend
    // whenever a manual turn is waiting for input, otherwise just wait for
    // the pending auto/enemy task to appear.
    const deadline = Date.now() + 20_000
    for (;;) {
      const s = await probeBattle(page)
      if (s.over) throw new Error('battle ended before the log could be opened')
      if (s.pending && s.entries > 0) break
      if (Date.now() > deadline) throw new Error('battle never scheduled a turn task')
      if (!s.pending) await u.click('BattleScene.button.defend')
      await page.waitForTimeout(250)
    }

    const lastEntry = await page.evaluate(() => {
      const s = (window as any).game.scene.getScene('BattleScene')
      const entries = s.battle.logger.getEntries()
      return entries[entries.length - 1].simple || entries[entries.length - 1].text
    })

    await u.click('BattleScene.button.full-log')

    // Modal is open: combat paused, pending turn task cancelled, backdrop and
    // Close registered for automation.
    const open = await probeBattle(page)
    expect(open.paused).toBe(true)
    expect(open.pending).toBe(false)
    expect(await u.get('BattleScene.hit.log-backdrop')).not.toBeNull()
    expect(await u.get('BattleScene.button.close')).not.toBeNull()

    // The panel actually renders entries (the old bug: cards drew over it and
    // the viewport stayed empty).
    const hits = await findSceneText(page, 'BattleScene', lastEntry)
    expect(hits.length).toBeGreaterThan(0)

    // Combat stays frozen while the log is open.
    await page.waitForTimeout(2500)
    const still = await probeBattle(page)
    expect(still.paused).toBe(true)
    expect(still.turn).toBe(open.turn)

    // Closing resumes: pump() re-schedules the cancelled turn task at once.
    await u.click('BattleScene.button.close')
    const closed = await probeBattle(page)
    expect(closed.paused).toBe(false)
    expect(closed.pending).toBe(true)

    // …and the battle genuinely progresses again.
    await page.waitForFunction(
      (t: number) => {
        const s = (window as any).game.scene.getScene('BattleScene')
        return s.battle.turnCount > t || s.battle.over
      },
      open.turn,
      { timeout: 15_000 },
    )
  })

  test('end-of-run screen lists every fight and opens the chosen log', async ({ page }) => {
    const u = await ui(page)

    // Start ResultScene directly with a two-fight fixture — deterministic,
    // no need to play a run to reach it.
    await page.evaluate(() => {
      const entry = (id: number, turn: number, simple: string) => ({
        id,
        turn,
        text: simple,
        simple,
        advanced: simple,
      })
      ;(window as any).game.scene.start('ResultScene', {
        result: {
          status: 'won',
          survivors: [],
          koIds: [],
          goldBanked: 10,
          itemsBanked: [],
          gearBanked: [],
          xpGained: {},
          fightLogs: [
            {
              fight: 1,
              nodeIndex: 0,
              nodeType: 'battle',
              enemies: ['Slime'],
              entries: [entry(0, 1, 'Alpha strikes the Slime for 12 damage.')],
            },
            {
              fight: 2,
              nodeIndex: 2,
              nodeType: 'boss',
              enemies: ['Dragon'],
              entries: [entry(1, 1, 'Beta is incinerated by the Dragon.')],
            },
          ],
        },
      })
    })
    await page.waitForFunction(
      () => (window as any).game.scene.isActive('ResultScene'),
      { timeout: 30_000 },
    )

    // The selector exists and defaults closed.
    expect(await u.get('result.fight-log')).not.toBeNull()

    // Fight 1 → its own entries render inside the panel.
    const sel1 = await u.select('result.fight-log', 'Fight 1 \u2014 Battle vs Slime')
    expect(sel1?.ok).toBe(true)
    expect(await u.get('ResultScene.button.close')).not.toBeNull()
    expect(
      (await findSceneText(page, 'ResultScene', 'Alpha strikes the Slime for 12 damage.')).length,
    ).toBeGreaterThan(0)

    // Close it, then pick the OTHER fight — different entries.
    await u.click('ResultScene.button.close')
    const sel2 = await u.select('result.fight-log', 'Fight 2 \u2014 Boss vs Dragon')
    expect(sel2?.ok).toBe(true)
    expect(
      (await findSceneText(page, 'ResultScene', 'Beta is incinerated by the Dragon.')).length,
    ).toBeGreaterThan(0)
    expect(
      (await findSceneText(page, 'ResultScene', 'Alpha strikes the Slime for 12 damage.')).length,
    ).toBe(0)
  })
})
