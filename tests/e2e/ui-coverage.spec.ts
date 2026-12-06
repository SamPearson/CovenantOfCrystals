/**
 * M1 Task 5 — UI-coverage enforcement gate.
 *
 * Walks the display list of every reachable scene and asserts that every
 * object with `input.enabled === true` is either registered in the test
 * registry or flagged via `tagInteractive`. This is the acceptance check
 * for the M1 tagging pass: any missed `setInteractive` site fails the build.
 *
 * Walked scenes (BootScene excluded — it is transient and torn down before
 * automation can touch it): MetaScene, RunScene, BattleScene, ResultScene.
 *
 * Phaser 4 Scene exposes its display list as `scene.children` (a
 * `DisplayList`); the underlying array is `scene.children.list`. Containers
 * expose their children via `getChildren()` / `.list`.
 */
import { test, expect } from '@playwright/test'

interface CoverageResult {
  misses: string[]
  totalInputEnabled: number
}

interface WalkableScene {
  scene: {
    children: { list: any[] }
    isActive?: () => boolean
    getScene: (key: string) => any
  }
  game: any
}

/**
 * Walk a single scene's display list, returning every input-enabled object
 * that is neither registered in the test registry nor flagged via
 * `tagInteractive`.
 */
async function walkScene(page: { evaluate: any }, sceneKey: string): Promise<CoverageResult> {
  return page.evaluate(
    (key: string): CoverageResult => {
      const game = (window as any).game
      const scene = game.scene.getScene(key)
      const registered = new Set((window as any).registeredObjs)

      const misses: string[] = []
      let totalInputEnabled = 0

      const nodeChildren = (node: any): any[] | undefined =>
        node.getChildren
          ? node.getChildren()
          : node.list
            ? node.list
            : node.children
              ? node.children.list
              : undefined

      const walk = (node: any): void => {
        if (!node) return
        const children = nodeChildren(node)
        if (children) {
          for (const child of children) walk(child)
        }
        const input = node.input
        if (input && input.enabled) {
          totalInputEnabled++
          if (!registered.has(node)) {
            const n = node as any
            misses.push(`${key} / ${node.type} / x:${Math.round(n.x)} y:${Math.round(n.y)} w:${Math.round(n.width)} h:${Math.round(n.height)} id="${n.testId ?? ''}" depth=${n.depth}`)
          }
        }
      }

      const sceneChildren = nodeChildren(scene)
      if (sceneChildren) {
        for (const child of sceneChildren) walk(child)
      }
      return { misses, totalInputEnabled }
    },
    sceneKey,
  )
}

async function enterScene(page: any, sceneKey: string): Promise<void> {
  if (sceneKey === 'RunScene') {
    // Enter via the Start Run button so the scene builds its full run UI.
    await page.evaluate(async () => {
      for (let i = 0; i < 100; i++) {
        const r = (window as any).__ui.click('MetaScene.button.start-run')
        if (r && r.ok) return
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    })
    await page.waitForFunction(
      () => (window as any).game.scene.isActive('RunScene'),
      { timeout: 30_000 },
    )
  } else if (sceneKey === 'BattleScene') {
    // Enter via the Test Battle button so the scene builds its battle UI.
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
  } else if (sceneKey === 'ResultScene') {
    // Start directly with a minimal RunResult fixture — deterministic, no
    // need to play a battle to reach it.
    await page.evaluate(async () => {
      const game = (window as any).game
      game.scene.start('ResultScene', {
        result: {
          status: 'won',
          survivors: [],
          koIds: [],
          goldBanked: 0,
          itemsBanked: [],
          gearBanked: [],
          xpGained: {},
        },
      })
    })
    await page.waitForFunction(
      () => (window as any).game.scene.isActive('ResultScene'),
      { timeout: 30_000 },
    )
  }
}

const WALKED_SCENES = ['MetaScene', 'RunScene', 'BattleScene', 'ResultScene'] as const

test.describe('UI coverage', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(
      () => (window as any).game !== undefined,
      { timeout: 30_000 },
    )
  })

  const runCoverage = async ({ page }: any, sceneKey: string) => {
    await enterScene(page, sceneKey)
    const result = await walkScene(page, sceneKey)
    expect(
      result.misses,
      `${sceneKey}: ${result.totalInputEnabled} input-enabled objects, ${result.misses.length} untagged`,
    ).toEqual([])
  }

  test('MetaScene: every input-enabled object is registered or tagged', async ({ page }) => {
    await runCoverage({ page }, 'MetaScene')
  })

  test('RunScene: every input-enabled object is registered or tagged', async ({ page }) => {
    await runCoverage({ page }, 'RunScene')
  })

  test('BattleScene: every input-enabled object is registered or tagged', async ({ page }) => {
    await runCoverage({ page }, 'BattleScene')
  })

  test('ResultScene: every input-enabled object is registered or tagged', async ({ page }) => {
    await runCoverage({ page }, 'ResultScene')
  })
})
