# Strategy 1 — Build Plan (Developer Handoff)

A task-level build plan for the semantic mirror layer
([strategy-1-semantic-mirror.md](./strategy-1-semantic-mirror.md) explains
*why*; this document explains *how*). Written to be handed to a
junior-to-mid developer: every milestone below is self-contained, lists the
exact files to touch, gives code sketches that match current repo
conventions, and ends with verifiable exit criteria.

**Companion documents:**

| Doc | Read it for |
| --- | --- |
| [README.md](./README.md) | Context: why the canvas has no DOM, shared constraints, strategy comparison |
| [strategy-1-semantic-mirror.md](./strategy-1-semantic-mirror.md) | Design rationale (why on-demand generation, why actions don't go through the mirror) |
| [strategy-1-milestones.md](./strategy-1-milestones.md) | Milestone overview with time estimates |
| **This file** | Step-by-step tasks, code sketches, exit criteria |

---

## Table of contents

| # | Milestone | Outcome when done | Branch → merge |
| --- | --- | --- | --- |
| **M0** | [Vertical spike](#m0--vertical-spike) | One button tagged, `window.__ui.click()` works, one green Playwright test | `automation-m0-spike` → PR merge *(close unmerged if the spike fails)* |
| **M1** | [Registry + full tagging](#m1--registry--full-tagging) | Every interactive widget has a stable test ID; CI walk spec enforces it across the reachable scenes | `automation-m1-tagging` → PR merge *(may be 2 PRs)* |
| **M2** | [Read API](#m2--read-api) | `window.__ui.snapshot()` / `.get()` return game state as JSON | `automation-m2-read-api` → PR merge |
| **M3** | [Action API](#m3--action-api--core-automation-milestone) | `click` / `setChecked` / `select` drive the whole game — **automation works** | `automation-m3-action-api` → PR merge |
| **M4** | [Bounds + visibility + hover](#m4--bounds--visibility--hover) | Layout assertions, `cssBounds()` for real mouse events, tooltip tests | `automation-m4-bounds` → PR merge ∥ M5 branch |
| **M5** | [Mirror DOM](#m5--mirror-dom) | DevTools element inspector shows the UI tree | `automation-m5-mirror` → PR merge ∥ M4 branch |
| **M6** | [Test migration + proof](#m6--test-migration--proof) | The broken E2E suite is rewritten and green; canvas UI has real coverage | `automation-m6-test-migration` → PR merge *(last required)* |
| ⏸️ | [Decision gate](#️--decision-gate-pause-here)    | Evaluate: stop / M7+M8 / consider Strategy 2 | *No branch — pause on `feature_play_automation`, everything merged* |
| **M7** | *(Optional)* [Clickable debug overlay](#m7--optional--clickable-debug-overlay) | Native `getByTestId().click()` mode via `?ui=1` | `automation-m7-overlay` → PR merge *(only if approved)* |
| **M8** | *(Optional)* [Hardening](#m8--optional--hardening) | Coverage check promoted to required CI, no-timer + flake audits | `automation-m8-hardening` → PR merge *(only if approved)* |

**Sequencing:** M0 → M1 → M2 → M3, then M4 ∥ M5 (parallelizable), both
feeding M6 → gate. M7/M8 only after the gate. Every `→` is also a **merge
point** — one branch off `feature_play_automation` per milestone, PR into
`feature_play_automation` once its exit criteria are green (details in [Git
workflow](#git-workflow-branch--merge-points)).

---

## Ground rules (apply to every milestone)

### Commands

```bash
npm install
npx playwright install chromium     # once per machine

npm run dev                        # terminal 1: Vite on :8080
npx playwright test                # terminal 2 (playwright.config.ts auto-starts
                                   # the dev server if none is running)
npm run test                       # Vitest unit + integration (must stay green)
npm run build                      # tsc --noEmit && vite build (must stay green)
```

### Git workflow (branch & merge points)

- **Base branch is `feature_play_automation`.** It is this repo's working
  branch (M0 + M1 are already complete and live on it; the repo uses a single
  working branch rather than a `trunk`/feature split). Never commit milestone
  work directly to `feature_play_automation`.
- **Cut a branch off `feature_play_automation` for each milestone**, named
  `automation-mN-<slug>` —
  `automation-m0-spike`, `automation-m1-tagging`, `automation-m2-read-api`,
  `automation-m3-action-api`, `automation-m4-bounds`, `automation-m5-mirror`,
   `automation-m6-test-migration` (+ `automation-m7-overlay`,
   `automation-m8-hardening` if approved). Cut the branch from the tip of
   `feature_play_automation` when you start that milestone's tasks.
- **One PR = one merge, opened only when that milestone's exit criteria are
   fully checked.** The checkboxes exist for exactly this. `feature_play_automation`
   must always be green after a merge: `npx playwright test` + `npm run test` +
   `npm run build` all pass on the PR branch before you request review.
- **Strict serial merges for M0 → M1 → M2 → M3:** cut the next branch only
  after the previous PR has merged (no stacked branches — they rot and make
  bisecting a failure ambiguous).
- **M4 ∥ M5 are the only parallel branches:** both cut from
   `feature_play_automation` after M3 merges. They touch disjoint files (M4:
   `test-registry.ts`, `tooltip.ts`, `helpers.ts`; M5: new `test-mirror.ts`,
   `main.ts`, `style.css`), so merge in whichever order they're ready — but
   **both must be merged before M6's branch is cut**. If one goes stale, rebase
   it onto `feature_play_automation` after the other merges — the file lists are
   disjoint, so expect no conflicts.
- **The decision gate is not a branch** — it happens on `feature_play_automation`
   with everything merged. Record the outcome (stop / M7 / M8 / Strategy 2) in
   the PR description of the next branch you cut — `docs/automation/` is
   never committed (next bullet), so this file can't carry it into git.
- **M7/M8 branches exist only after gate approval**; M8 goes last so its
  audits cover everything M1–M7 added.
- **Pre-M0 state: clear.** `ui_fixes` already merged (PR #9, `d2a1655`)
  and `window.game` is live at `src/main.ts:7` — M0's only dependency is
   satisfied, so branches are cut straight from `feature_play_automation`'s tip
   with nothing else pending.
- **`docs/automation/` is chat workspace — never commit it.** This folder
  (this plan and the companion reports) stays untracked on purpose; no
  milestone branch or PR may include files from it. Stage `src/`,
  `tests/`, and tracked `docs/` files explicitly — never `git add -A`
  (it would sweep this folder in).
- **PR size sanity:** M1 alone touches ~30 files. It stays one branch, but
  split into two PRs if review demands it: (1) factories + registry +
  coverage spec, (2) the 26 ad-hoc tagging sites + remaining scenes. Both
  PRs must land before M1 counts as done.

### Repository conventions you must follow

- **TypeScript is `strict` with `noUnusedLocals` / `noUnusedParameters`**
  (`tsconfig.json`). An unused import fails `npm run build`.
- **`tsconfig.json` only includes `src/`.** Playwright transpiles
  `tests/e2e/*.spec.ts` itself; Vitest picks up `tests/**/*.test.ts`.
- **Pure logic lives outside Phaser.** Put slug/ID/JSON-shape logic in
  modules that don't import Phaser at runtime (type-only imports are fine)
  so Vitest can unit-test them in the `node` environment
  (`vitest.config.ts` → `environment: 'node'`).
- **No per-frame work.** Nothing in the registry/mirror may run on a game
  loop, `requestAnimationFrame`, or `setInterval`. Generation happens on
  events (register/destroy/scene lifecycle), never on a timer.
- **Mirror is read-only for input.** The DOM mirror never forwards clicks
  to the game and never sets `pointer-events: auto` (M7's overlay is the
  only exception, and only behind `?ui=1`).
- **Docs:** update [docs/testing.md](../testing.md) in M6 when selectors
  change.
- **Known pre-existing failure:** `tests/integration/skill-verification.test.ts`
   → `frost_bite > applies SPD debuff` fails on `feature_play_automation` as of
   PR #9 (`d2a1655`)
  — combat logic, unrelated to automation, left for a separate fix. For
  every milestone below, "tests green" means **no new failures beyond this
  one**.

### The API contract (normative — build toward this)

`window.__ui` is mounted by M0 (just `click`) and completed by M3–M4.
Final shape:

```ts
// Serialized entry returned by snapshot()/get() — JSON-safe, no functions.
interface UiSnapshotEntry {
  id: string                       // e.g. "MetaScene.button.start-run"
  kind: 'button' | 'checkbox' | 'dropdown' | 'text' | 'hit'
  label: string                    // caption at creation time
  sceneKey: string                 // "MetaScene" | "RunScene" | …
  text?: string                    // live Text.text for text-bearing widgets
  disabled?: boolean
  checked?: boolean
  visible: 'yes' | 'no' | 'clipped' // 'clipped' = inside a scrolled-out scroll region
  bounds?: { x: number; y: number; w: number; h: number }  // game coords (960×540)
}

interface UiApi {
  readonly version: 1
  readonly generation: number      // bumps on every registry change
  snapshot(): UiSnapshotEntry[]
  get(id: string): UiSnapshotEntry | null
  click(id: string): { ok: true } | { ok: false; reason: 'not-found' | 'disabled' }
  setChecked(id: string, value: boolean): { ok: boolean; reason?: string }
  select(id: string, optionLabel: string): { ok: boolean; reason?: string }   // dropdowns
  setText(id: string, value: string): { ok: boolean; reason?: string }        // DOM inputs
  bounds(id: string): { x: number; y: number; w: number; h: number } | null   // game coords
  cssBounds(id: string): { x: number; y: number; w: number; h: number } | null // viewport (CSS) coords — what page.mouse.move() takes
  tooltip(): { text: string }[] | null        // current on-screen tooltip lines (M4)
}
```

TypeScript declaration (put in `src/game/ui/test-api.d.ts`):

```ts
import type { UiApi } from './test-registry'
declare global {
  interface Window {
    __ui?: UiApi
  }
}
export {}
```

### Test ID scheme (normative)

- **Default** (when a factory call supplies no `testId`):
  `"{sceneSysSettingsKey}.{kind}.{slug(label)}"`
  → `MetaScene.button.start-run`, `MetaScene.dropdown.tavern`.
- **Slug:** `label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')`.
- **Explicit IDs are required when the default would be ambiguous** —
  same label used twice in one scene ("Close", "›", "+", "New"), or when
  the element is one of many in a loop (rows/cards/slots): use a domain
  ID instead — `boxes.slot.3`, `battle.card.c_knight`,
  `script.row.{scriptId}`.
- IDs are **globally unique** (the registry is one flat map). A duplicate
  registration logs `console.warn` and gets a numeric suffix (`…#2`); a
  walkthrough producing warnings means someone forgot an explicit ID.

---

## M0 — Vertical spike

**Goal:** prove the core mechanism before mass instrumentation — a widget's
action can be captured at construction, stored under an ID, and invoked
later from Playwright.
**Depends on:** nothing.
**Git:** cut `automation-m0-spike` from `feature_play_automation`'s tip — no pre-M0
landings needed (`ui_fixes` merged as PR #9; `window.game` already live
at `src/main.ts:7`). Open the PR once exit criteria are
green and merge it — the spike's registry file and `makeButton` change are
the seed M1 builds on, so this branch must land, not get thrown away. (The
only exception: if the spike *fails* to prove the mechanism, close the
branch unmerged and revisit [strategy-1-semantic-mirror.md](./strategy-1-semantic-mirror.md)
instead of forcing it.)
**Risk if skipped:** you discover a blocker only after tagging 100 widgets.

### Tasks

- [ ] **1. Create `src/game/ui/test-registry.ts`** with the minimal
      surface needed now (grow it in later milestones — do not stub the
      whole API yet):

      ```ts
      // Framework-agnostic on purpose: only requires the object to have
      // `.on('destroy', …)` so Vitest can unit-test with plain mocks.
      interface Destroyable {
        on(event: 'destroy', fn: () => void): unknown
      }

      interface Entry {
        id: string
        kind: string
        label: string
        sceneKey: string
        invoke?: () => void
      }

      const entries = new Map<string, Entry>()

      export function register(entry: Entry, obj: Destroyable): void {
        // Duplicate ids get a numeric suffix, so the destroy-by-id cleanup
        // below can never delete someone else's entry (the API contract
        // promises `…#2`; M1 task 6 watches for these warnings).
        let id = entry.id
        if (entries.has(id)) {
          let n = 2
          while (entries.has(`${id}#${n}`)) n++
          console.warn(`[ui-registry] duplicate id "${id}" — using "${id}#${n}"; add an explicit testId`)
          id = `${id}#${n}`
        }
        entries.set(id, { ...entry, id })
        obj.on('destroy', () => entries.delete(id))
      }

      export function invoke(id: string): boolean {
        const e = entries.get(id)
        if (!e?.invoke) return false
        e.invoke()
        return true
      }
      ```

      Note the two cleanup layers: the `destroy` listener above, plus a
      scene-`SHUTDOWN` sweep added in M1 (Phaser 4 has **no** `shutdown()`
      method — cleanup must hang off `Phaser.Scenes.Events.SHUTDOWN`, see
      the comment block in `MetaScene.create()` lines 228–234 for why).

- [ ] **2. Thread `testId?: string` into `makeButton`'s opts**
      (`src/game/ui/widgets.ts` line 144). The opts object today is
      `{ width?, height?, color?, labelColor?, fontSize? }` — add
      `testId?: string`. At the end of the factory, before `return`:

      ```ts
      register({
        id: opts.testId ?? defaultId(scene, 'button', label),
        kind: 'button',
        label,
        sceneKey: scene.sys.settings.key,
        invoke: () => { if (!disabled) onClick() },   // honors the closure state
      }, container)
      ```

      (`defaultId()` and `slug()` are the pure helpers — put them in
      `test-registry.ts` or a sibling `test-ids.ts` so Vitest can cover
      them; add a small `test-registry.test.ts` for slug + duplicate
      behavior.)

- [ ] **3. Tag exactly one call site explicitly** — the **Start Run**
      button in `src/game/scenes/MetaScene.ts` (lines 134–141):

      ```ts
      makeButton(this, width / 2 - 235, 8, 'Start Run', () => this.scene.start('RunScene'),
        { width: 150, height: 32, testId: 'MetaScene.button.start-run' })
      ```

- [ ] **4. Mount the global in `src/main.ts`**, next to the existing
      `window.game` assignment (line 7). **No gate** — decision recorded:
      the automation API ships **active in production** (`window.game`
      already does; single-player game, no server authority — don't
      build and maintain a second, gated code path):

      ```ts
      window.__ui = { version: 1, generation: 0, click(id) { … } } as UiApi
      ```

      (`?ui=1` still matters later — but only as M7's overlay-*mode*
      switch, which changes input routing. `import.meta.env` stays unused
      in the repo.)

- [ ] **5. Write `tests/e2e/m0-spike.spec.ts`:**

      ```ts
      import { test, expect } from '@playwright/test'

      test('Start Run navigates to RunScene via __ui.click', async ({ page }) => {
        await page.goto('/')
        await page.waitForFunction(() => (window as any).game !== undefined, { timeout: 30_000 })

        // BootScene waits on webfonts + a 500ms timer before MetaScene builds
        // its buttons, so poll until the entry registers — a click while it's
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

        await page.waitForFunction(() =>
          (window as any).game.scene.isActive('RunScene'))
      })
      ```

      **Port note:** Playwright's `webServer`/`baseURL` must match Vite's
      actual port — `vite.config.ts` pins **8080**, but `playwright.config.ts`
      said 5173 (the Vite default) and timed out; both were fixed to 8080
      with this milestone. If the webServer ever times out again, check the
      port against `vite.config.ts` first.

### Exit criteria

- [ ] `npx playwright test tests/e2e/m0-spike.spec.ts` green.
- [ ] `npm run test` and `npm run build` still green.
- [ ] Console check in a manual browser session: load `/`, run
      `__ui.click('MetaScene.button.start-run')` in DevTools — the scene
      changes.

### Pitfalls

- **Don't emit raw `pointerdown` for buttons in M0** — store the `onClick`
  closure instead. Emitting works too (the scroll region does it at
  `widgets.ts:506`) but the closure already encodes the `disabled` check;
  the emit fallback is reserved for ad-hoc tagged objects in M1.
- **Registration must happen at widget construction**, not in the click
  handler or a later refresh — `Panel.rebuild()` destroys and recreates
  content on every store change, and the `destroy` listener is what keeps
  the map honest.

---

## M1 — Registry + full tagging

**Goal:** every interactive element in the game has a stable, structural
test ID, enforced by CI. This is the foundation every later milestone reads.
**Depends on:** M0 (its PR merged).
**Git:** branch `automation-m1-tagging` from the merged M0 tip. Largest
milestone — if you split it (see Git workflow), land PR 1 (factories +
registry + coverage spec) before starting PR 2's tagging sweep; both must
be merged before M2's branch is cut.

### Tasks

- [ ] **1. Extend opts with `testId?: string` in the remaining factories**
      in `src/game/ui/widgets.ts` and register each at the end of the
      factory:

      | Factory | Line | Register as `kind` | Notes |
      | --- | --- | --- | --- |
      | `uiText` | 25 | `text` | no `invoke`; `text: () => text.text` |
      | `makeButton` | 144 | `button` | done in M0 |
      | `makeCheckbox` | 256 | `checkbox` | `invoke` = internal `toggle()`; `checked` getter; also store `setChecked` |
      | `makeDropdown` | 593 | `dropdown` | `invoke` = open/close; store `selectOption(label)` (find option by label → run its `onClick` → `closeDropdown()`, mirroring lines 714–717) |
      | `makeBadge` | 222 | `text` (read-only) | optional; only if a test needs it |
      | `makePanel` / `makeSubpanel` | 57 / 111 | — | **do not register** (decorative, not interactive) |
      | `makeScrollRegion` | 348 | `hit` (the `layer`) + record content container | see task 4 |

- [ ] **2. Write `tagInteractive()`** — same file or `test-registry.ts`:

      ```ts
      export function tagInteractive(
        scene: Phaser.Scene,
        obj: Phaser.GameObjects.GameObject & { setInteractive?: unknown },
        id: string,
        opts: { kind?: Entry['kind']; label?: string; invoke?: () => void } = {},
      ): void
      ```

      It fills defaults (`kind: 'hit'`, `label: id`) and calls `register`.
      For objects whose handler ignores its argument (most of them — check
      each call site!), default `invoke` is
      `() => obj.emit('pointerdown', fakePointer(boundsOf(obj)))` where
      `fakePointer` is `{ x, y, worldX, worldY, leftButton: true, … }`
      cast `as unknown as Phaser.Input.Pointer`. If a handler *reads* the
      pointer (e.g. uses `pointer.worldX`), `fakePointer` must carry the
      object's world-bounds center — see M4's `boundsOf` helper; until M4
      exists, compute it inline with `getWorldTransformMatrix()`.

- [ ] **3. Tag all 26 ad-hoc `.setInteractive()` sites outside
      `widgets.ts`.** Full inventory with file:line is
      [Appendix A](#appendix-a--ad-hoc-setinteractive-inventory). Naming:
      explicit domain ID for loop-generated rows/cards
      (`equip.row.{charId}`), default scheme for one-offs. While touching
      each site, note in the PR description whether its handler reads the
      `pointer` argument (affects `fakePointer` correctness).

- [ ] **4. Scroll regions** (`makeScrollRegion`, `widgets.ts:348`): the
      `layer` registers as `kind: 'hit'` with its `testId`; additionally
      record on the entry: the `content` container reference, the viewport
      rect `{x, y, w, h}` (local to `container`), and `scrollOffset()`.
      M4's visibility logic needs exactly these three. The interactive
      children *inside* content are registered normally by their own
      factories — no special casing at registration time.

- [ ] **5. Scene-`SHUTDOWN` sweep.** In `test-registry.ts`, export
      `sweepScene(sceneKey: string)` and call it from each scene's existing
      SHUTDOWN hook (MetaScene already has one — `onSceneShutdown` at line
      240; the other four scenes need a one-liner added in `create()`):

      ```ts
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => sweepScene(this.sys.settings.key))
      ```

      Belt-and-braces: per-object `destroy` listeners (M0) should already
      fire because DisplayList destroys children on shutdown (see the
      MetaScene comment), but the sweep guarantees no leak across
      `scene.restart()` (theme edits restart MetaScene — lines 390–404).

- [ ] **6. Duplicate detection** — keep the M0 `console.warn`; also have
      `snapshot()`-adjacent dev logging print any id containing `#2` after
      a manual walkthrough.

- [ ] **7. Write `tests/e2e/ui-coverage.spec.ts`** — the enforcement
      gate. Walk the **four reachable scenes** (`MetaScene`, `RunScene`,
      `BattleScene`, `ResultScene`; `BootScene` is excluded — it's a
      transient splash that starts MetaScene and stops itself, is never
      active at rest, and has no interactive objects):

      ```ts
      // Reaching the scene is part of the assertion: waitForFunction
      // throws on timeout, so a scene the spec failed to enter fails
      // loudly instead of being silently skipped.
      // (`Page` type: `import type { Page } from '@playwright/test'`.)
      async function walkActive(page: Page, sceneKey: string): Promise<string[]> {
        await page.waitForFunction(
          (k) => (window as any).game.scene.isActive(k), sceneKey)
        // Mirrors the traversal in widgets.ts findButtonAt (441–481).
        return page.evaluate((k) => {
          const game = (window as any).game
          const scene = game.scene.getScene(k)
          const out: string[] = []
          const walk = (obj: any) => {
            if (obj.input && obj.input.enabled && !obj.__uiTagged) out.push(debugName(obj))
            if (obj.list) obj.list.forEach(walk)          // Container children
          }
          scene.children.list.forEach(walk)
          return out
        }, sceneKey)
      }

      // Per scene: drive there first, then walk.
      const click = (id: string) =>
        page.evaluate((i) => (window as any).__ui.click(i), id)

      expect(await walkActive(page, 'MetaScene')).toEqual([])
      await click('MetaScene.button.test-battle')          // → BattleScene
      expect(await walkActive(page, 'BattleScene')).toEqual([])
      await page.evaluate(() => (window as any).game.scene.start('MetaScene'))
      await click('MetaScene.button.start-run')            // → RunScene
      expect(await walkActive(page, 'RunScene')).toEqual([])
      await page.evaluate(() => (window as any).game.scene.start('ResultScene', {
        result: { status: 'won', survivors: [], koIds: [], goldBanked: 100,
                  itemsBanked: [], gearBanked: [], xpGained: {} },
      }))
      expect(await walkActive(page, 'ResultScene')).toEqual([])
      ```

      Why each scene is reachable without playing the game:

      - **BattleScene** — MetaScene's **Test Battle** button
        (`MetaScene.ts:142–149`) starts it bare; `create()` handles the
        absent payload with default party/squad fallbacks
        (`BattleScene.ts:161–171`). If the profile has no party it
        renders the empty-party surface — still walk it.
      - **ResultScene** — start it directly with a minimal `RunResult`
        fixture (`src/core/types.ts:326–337`); `buildSummary` then
        creates the real buttons (`ResultScene.ts:151, 166`). Deterministic
        — no need to play a battle to reach it.
      - **Returns to MetaScene** — `game.scene.start('MetaScene')` is
        safe: MetaScene's `create()` rebuilds everything from the store
        (the theme-change restart does exactly this).
      - The direct starts are possible because `window.game` is already
        exposed (`src/main.ts:7`).

      Two ways to satisfy `obj.__uiTagged`: set it in `register()` (one
      line — simplest, do that), or compare against the registry. During
      the MetaScene pass, open Tavern/Armory dropdowns so their option
      items exist (created on open, destroyed on close —
      `widgets.ts:655–667`; a resting walk never sees them).

### Exit criteria

- [ ] `npx playwright test tests/e2e/ui-coverage.spec.ts` green — all
      four walked scenes (BootScene excluded as transient; see task 7).
- [ ] Manual walkthrough of every MetaScene tab, RunScene, and one battle:
      **zero** `[ui-registry] duplicate id` warnings in the console.
- [ ] `npm run test` green — includes new unit tests for `slug()`,
      `defaultId()`, duplicate-suffixing, and `register`/`destroy`
      cleanup (mock objects with a jest-style `on`).
- [ ] `npm run build` green.

### Pitfalls

- **`makeScrollRegion`'s content is `visible = false` by design** (baked
  into a `DynamicTexture`, `widgets.ts:368–370`). Its children still have
  `input.enabled === true` and *must* be tagged — the coverage walk sees
  them regardless of `visible`, so don't "fix" them by skipping invisible
  objects in the walker.
- **Dropdown menus are transient** — their option items only exist while
  open (`openDropdown` creates them, `closeDropdown` destroys them at
  lines 655–667). A resting-state walk will not see them; that's
  expected, tag the factory path, not individual options.
- **Same-label buttons exist all over** ("Close" in RunScene ×2,
  combat-log; "›"/"‹" pagers; "+" steppers). Rely on the collision warn —
  if you see it, add an explicit `testId`.
- **`character-detail.ts` is a function, not a class** — its buttons are
  created via `makeButton` (lines 297–298, 305) so they're covered by
  factory tagging; only the pencil `pencilText.setInteractive()` (line 86)
  needs `tagInteractive`.

---

## M2 — Read API

**Goal:** tests can ask the game what exists and what it says, as JSON.
**Depends on:** M1 (its PR merged).
**Git:** branch `automation-m2-read-api` off `feature_play_automation` after M1's merge;
one PR at exit criteria.

### Tasks

- [ ] **1. Add snapshot serialization to `test-registry.ts`:**

      ```ts
      export function snapshot(): UiSnapshotEntry[] {
        return [...entries.values()].map((e) => ({
          id: e.id, kind: e.kind, label: e.label, sceneKey: e.sceneKey,
          text: e.getText?.(),
          disabled: e.getDisabled?.(),
          checked: e.getChecked?.(),
          visible: computeVisible(e),     // stub 'yes' in M2; real logic in M4
          bounds: e.getBounds?.(),        // optional; M4 makes this universal
        }))
      }
      ```

      - [ ] **1a. Extend the `Entry` interface to carry the optional
      getters** — `snapshot()` reads `e.getText?.()`, `e.getDisabled?.()`,
      `e.getChecked?.()`, `e.getBounds?.()`, so those fields must exist on
      `Entry` or TS rejects the calls today:

      ```ts
      export interface Entry {
        id: string
        kind: string
        label: string
        sceneKey: string
        invoke?: () => void
        // M2 adds:
        getText?: () => string
        getDisabled?: () => boolean
        getChecked?: () => boolean
        getBounds?: () => { x: number; y: number; w: number; h: number }
      }
      ```

      - [ ] **1b. Store a *live* getter at registration in each factory**
      (read the value at call time — never at registration, so the
      snapshot tracks live changes):
      - `getText: () => text.text` — live; MetaScene updates the label
        via `headerGold.setText(...)` on every store change
        (MetaScene.ts:382). The getter reads the live `Text`, so the
        snapshot is always current.
      - `getDisabled: () => disabled` — the closure variable inside
        `makeButton` (line 201), not derivable from the GameObject
        (the only visual trace is the fill color, `applyDisabled()`
        line 203). This is why the registry stores getters instead of
        reading the scene graph.
      - `getChecked: () => isChecked` — the closure variable inside
        `makeCheckbox` (line 322).

- [ ] **2. Expose on `window.__ui`:** `snapshot()`, `get(id)`,
      `generation`. `generation` increments inside `register()` and on
      every delete (the `destroy` listener and the sweep) — one
      `bumpGeneration()` helper called from both.

- [ ] **3. Invalidation:** none needed for the *data* (it's read live).
      The M5 mirror subscribes to a tiny event emitter on the registry
      (`onChange(cb)`) — add the emitter now (a `Set<() => void>` and
      `notify()` inside `bumpGeneration`), use it in M5.

- [ ] **4. Spec `tests/e2e/read-api.spec.ts`:**
      - read       `get('MetaScene.text.header-gold')` and assert it ends with
        `" gold"` — first add `testId: 'MetaScene.text.header-gold'` to
        `headerGold`'s `uiText` call (`MetaScene.ts:122`; it is created
        with an **empty label** and updated via `setText()`, so the
        default slug would be unusable);
      - perform any state change (e.g. `__ui.click` a tab button);
      - assert `generation` increased **or** the snapshot reflects the new
        panel (both are valid; pick what the rebuild timing supports —
        store notifications are synchronous, so the snapshot after an
        awaited `evaluate` will already be fresh);
      - assert `get('does-not-exist')` returns `null`.

### Exit criteria

- [ ] `npx playwright test tests/e2e/read-api.spec.ts` green.
- [ ] `npm run test` green — unit tests for `snapshot()` JSON-shape
      (mock entries with/without optional getters).
- [ ] `npm run build` green.

### Pitfalls

- **Never return the live entry objects** from `snapshot()` — they hold
  GameObject references and closures. Always copy to the plain
  `UiSnapshotEntry` shape; leaking a Phaser object into `page.evaluate`'s
  serialization produces `undefined` fields and confuses everyone.
- **`text` can be stale relative to the canvas only if you cache it** —
  read `Text.text` at call time (the getter pattern), never at
  registration time.

---

## M3 — Action API (core automation milestone)

**Goal:** tools with JS access can drive the entire game. After this,
automation works end-to-end; everything that follows is ergonomics.
**Depends on:** M2 (its PR merged).
**Git:** branch `automation-m3-action-api` off `feature_play_automation` after M2's merge;
one PR at exit criteria. This is the milestone to tag in the PR title
(e.g. `automation: M3 action API — game drivable via __ui`) — it's the
point where the project's goal is first fully met.

### Tasks

- [x] **1. `click(id)`** — done 2026-12-06. Resolves the entry and: if it
      has `invoke` (factory-registered buttons/checkboxes/dropdowns) →
      calls it, honoring `disabled` **before** invoking (returns
      `{ ok: false, reason: 'disabled' }`); else → `{ ok: false,
      reason: 'not-found' }`. Synchronous, JSON-safe.

- [x] **2. `setChecked(id, value)`** — done 2026-12-06. Uses the
      `Checkbox.setChecked` handle stored at registration. Deliberately
      does **not** fire `onChange` (programmatic set ≠ user toggle).

- [x] **3. `select(id, optionLabel)`** — done 2026-12-06. Dropdown entry
      stores `selectOption`: find the `DropdownOption` by exact label, run
      `onClick`, then `closeDropdown()`. Returns `not-found` if no option
      matches (case-sensitive).

- [x] **4. `setText(id, value)`** — done 2026-12-06. Registers the four
      real `<input>` elements the game creates outside Phaser:
      `profile-panel.ts` `createNewProfile` (line 141) and `renameProfile`
      (line 189) with `kind: 'text'` + a `setText` handle that dispatches
      `change` + `keydown` Enter + `blur` (the panels listen for `blur` /
      `keydown Enter`, not `change`; the handle drives those events).
      `importProfile` (line 237) is a file input and is **not** registered
      — Playwright drives it with `setInputFiles` directly.
      `party-panel.ts` `editCharacterName` (line 167) registered with
      `kind: 'text'` + the same handle.

- [x] **5. Helpers `tests/e2e/helpers.ts`** — done 2026-12-06. The wrapper
      every future spec uses (click, text, waitForGenerationAbove,
      snapshot, get, setChecked, select … same shape).

- [x] **6. Proof spec `tests/e2e/meta-drive.spec.ts`** — done
      2026-12-06. Drives MetaScene end-to-end with **zero** canvas clicks
      and zero coordinate math: selects Party from the Tavern dropdown,
      reads header gold, opens the New Profile dialog, types a name into
      the DOM text input, returns to Boxes, Start Run → Exit → back.

### Exit criteria

- [x] `npx playwright test tests/e2e/meta-drive.spec.ts` green — 1 passed
      (2026-12-06).
- [x] The spec contains no `page.mouse.*`, no `page.click(`, no
       coordinates — only `ui(page).…` calls. (Reviewers: enforce this.)
- [ ] `npm run test` + `npm run build` green. (Test: 763 passed / 1
      pre-existing unrelated failure in `skill-verification.test.ts`
      `frost_bite` SPD-debuff — unrelated to M3. Build: `tsc --noEmit`
      clean; vite build fails only on permission to write
      `/var/www/game.spearson.link`.)

### Pitfalls

- **Scene transitions invalidate everything** — after `click` starts a new
  scene, old IDs are gone (destroy listeners fired). Tests must re-query
  (`snapshot()`), not hold IDs across a transition. Say this in the
  helpers' JSDoc.
- **`MetaScene.showTab()` rebuilds all tab buttons on every switch**
  (lines 301–355) — IDs are stable (same labels → same defaults), but any
  `generation` you cached is immediately stale; use
  `waitForGenerationAbove` only when you need to *wait*, not before every
  read (reads are always live).
- **Disabled-state tests:** `makeButton.setDisabled` is called in several
  places (e.g. script-library `Edit`/`Copy`/`Delete` when nothing is
  selected, lines 90/101/112). Assert `disabled: true` in the snapshot
  *and* that `click` returns `reason: 'disabled'` — both paths must agree.

---

## M4 — Bounds + visibility + hover

**Goal:** layout assertions and tests for behaviors that need genuine
pointer input (tooltips, drag-scroll). **Depends on:** M3 (its PR merged).
*(Parallel with M5 — different files, no overlap: this touches
`test-registry.ts` + `tooltip.ts`; M5 touches a new `test-mirror.ts`.)*
**Git:** branch `automation-m4-bounds` off `feature_play_automation` after M3's merge —
**concurrently with M5's branch** (the only allowed parallel pair; both cut
from the same `feature_play_automation` tip). Merge M4's PR when its exit criteria are green;
if M5 merges first, rebase M4 before review. Both must be merged before
M6.

### Tasks

- [x] **1. `boundsOf(obj)` helper** (pure-ish, unit-testable with mocks):
  Implemented in `test-registry.ts:250-274`. Prefers `obj.getBounds()`;
  falls back to `getWorldTransformMatrix().getX/Y(0,0) + width/height`.
  Boundable objects (`obj && typeof obj.getBounds === 'function'`) store
  `getBounds` on the entry at registration; the registry also keeps
  `getScroll` for scroll regions. Verified against `getBounds()` for a
  few console objects before trusting the fallback.

      ```ts
      function boundsOf(obj: any): Rect | null {
        if (typeof obj.getBounds === 'function') return normalize(obj.getBounds())
        // Containers / objects without getBounds: world matrix + local size
        const m = obj.getWorldTransformMatrix()
        const w = obj.width ?? 0, h = obj.height ?? 0
        return { x: m.getX(0, 0), y: m.getY(0, 0), w, h }
      }
      ```

      Verify against `getBounds()` (Text/Rectangle/Image have it) for a
      few objects in the console before trusting the fallback —
      `getWorldTransformMatrix().getX/Y(0,0)` gives the *origin* corner,
      which is top-left only for `origin(0,0)` objects; buttons' hit rects
      are origin-0.5 (created at `width/2, height/2`, line 166), so prefer
      `getBounds()` whenever the object offers it. Store `getBounds` on
      the entry at registration for every registered kind.

- [x] **2. `computeVisible(entry)`** (replaces the M2 stub):
  Implemented in `test-registry.ts:204-248`. Chain-walks `obj.parentContainer`
  to the root (any ancestor `visible === false` → `'no'`); scroll-region case
  computes the child's Y in content space against `viewport.y + scrollOffset`
  … `+ viewport.y + viewport.height` (±1 px) → `'yes'`/`'clipped'`; else `'yes'`.
  `Entry.getScroll?: () => { contentY:number; viewport:{x,y,width,height}; scrollOffset:number }`
  added for task 2.2. Unit-tested for chain-walk + clip math in
  `test-registry.test.ts:62-114`.
      1. Walk `obj.parentContainer` chain to the root — if any ancestor
         has `visible === false`, return `'no'`. (This is the panel-switch
         case: `MetaScene.showTab` hides panels via
         `container.setVisible(false)`, line 282, while children stay
         `visible === true`.)
      2. Scroll-region case (entries flagged in M1 task 4): if the entry
         is inside a registered scroll-region content container, compute
         the child's Y in content space and compare against
         `viewport.y + scrollOffset()` … `+ viewport.h` — inside →
         `'yes'`, outside → `'clipped'`.
      3. Otherwise → `'yes'`.
      Unit-test the pure parts (chain-walk logic, clip math) in Vitest
      with mock objects — no Phaser needed if you pass plain
      `{ visible, parentContainer }` shapes.

- [x] **3. `cssBounds(id)`:**

      ```ts
      const r = game.canvas.getBoundingClientRect()
      const sx = r.width / 960, sy = r.height / 540     // GAME_WIDTH/HEIGHT from config.ts
      return { x: r.left + b.x * sx, y: r.top + b.y * sy, w: b.w * sx, h: b.h * sy }
      ```

      Compute **at call time, never cache** — `Scale.FIT` + `CENTER_BOTH`
      re-fit the canvas on every resize and fullscreen toggle
      (`src/core/fullscreen.ts`; the MetaScene Fullscreen button calls
      `scale.refresh()` at line 189). The result is **viewport (CSS)
      coordinates** — exactly what `page.mouse.move()` takes; do **not**
      add `window.scrollX/Y` (that would be page coordinates and would
      break the moment the page scrolls). `Scale.Manager.transformX/Y(pageX)`
      exists for the inverse direction if you ever need it.

- [x] **4. Expose the current tooltip.** Tooltips are canvas-drawn — the
      mirror can't see them, so expose the data: in
      `src/game/ui/tooltip.ts`, the per-scene `stateFor(scene)` already
      holds `handle`; also stash `lines` in `showTooltip` (`tooltip.ts`
      lines 95–108) and clear it in `hideTooltip` (line 148). Expose
      `__ui.tooltip()` reading the *active* scene's state
      (`game.scene.getScenes(true)[0]`).

- [x] **5. Hover helper in `tests/e2e/helpers.ts`:**

      ```ts
      hover: async (id: string) => {
        const b = await page.evaluate((i) => (window as any).__ui.cssBounds(i), id)
        await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2)
      }
      ```

- [x] **6. Spec `tests/e2e/hover.spec.ts`:**
      - hover a tooltip-attached target and assert `__ui.tooltip()`
        becomes non-null after the 150 ms delay (`TOOLTIP_DELAY`,
        `tooltip.ts:25`) and is `null` after moving the mouse away.
        Good targets (all call `attachTooltip`): boxes-panel character
        cells (line 112), equip-panel rows (lines 82/109/163/245),
        shop/recruitment/inventory rows. Equip-panel is easiest: it's a
        default MetaScene tab.
      - assert `bounds()` of the header gold text is inside
        `{x:0,y:0,w:960,h:540}`; assert `cssBounds()` lies within
        `canvas.getBoundingClientRect()` — then `page.setViewportSize()`
        and assert **again** (proves the no-caching rule).

### Exit criteria

- [x] `npx playwright test tests/e2e/hover.spec.ts` green (run it 3× —
      hover tests are timing-sensitive; flakiness here means your delay
      handling is off, not that you should raise timeouts blindly).
- [x] Unit tests green for `computeVisible` chain-walk + clip math and
      `boundsOf` with mocked `getBounds`/matrix objects.
- [x] `npm run test` + `npm run build` green.

### Pitfalls

- **`getBounds()` on a Container** unions children — that's usually what
  you want for a card, but confirm for `makeBadge`-style containers
  (badge sets `setSize`, line 241, so local size is available too).
- **Tooltips have a hover delay and a swap policy** — one tooltip per
  scene; sweeping the mouse across rows replaces content after 150 ms
  (`showTooltip`, `tooltip.ts:95–108`, calls `hideTooltip` first at line
  102). Tests must park the
  mouse and wait; don't assert during movement.
- **Fullscreen changes both coordinate spaces** — after toggling
  fullscreen, `cssBounds` must still land inside the canvas rect. If a
  test flakes only in fullscreen, the bug is caching.

**STATUS — COMPLETED** (branch `automation-m4-bounds`, commit `856979c`):

- Task 1 `boundsOf(obj)`: `test-registry.ts:250-274`. Prefers `getBounds()`;
  falls back to world-matrix + local size.
- Task 2 `computeVisible(entry)`: `test-registry.ts:204-248`. Chain-walk +
  scroll-region clip math; `Entry.getScroll` added for scroll regions.
- Task 3 `cssBounds(id)`: `main.ts:24-28` (see task note above). Never cached.
- Task 4 tooltip: `tooltip.ts:80-135` (already implemented) — `lines` stashed
  in `showTooltip`, cleared in `hideTooltip`; `__ui.tooltip()` reads the active
  scene's `SceneTooltipState`.
- Task 5 hover helper + Task 6 `tests/e2e/hover.spec.ts`: flat `test()` suite;
  three tests — viewport `cssBounds` (re-check under `setViewportSize`),
  `bounds()` fit, and scene tooltip via the default Boxes tab.
- **Exit criteria: green.** `hover.spec.ts` ran 3×, 3/3 each run (default active
  tab is `boxes`; cells render ~1s after load, so the test waits via
  `waitForFunction` before querying a `boxes.cell.*` id). `npx tsc --noEmit`
  clean; `vite build` clean (102 modules). `npm run test`: 752 passed, 1 failed.
- **Known non-blocking failure:** `frost_bite` (mage) SPD debuff in
  `skill-verification.test.ts`. Confirmed pre-existing on base `4584cf6`
  (identical failure there), so it is **not** an M4 regression — it is a
  combat/stat-debuff edge case outside this milestone's scope.
- **Loose end from M1:** duplicate-id warnings at runtime (e.g.
  `MetaScene.button.#2`); not blocking.

---

## M5 — Mirror DOM

**Goal:** the original complaint — "the element inspector only sees a
canvas" — is fixed; standard locator assertions become possible.
**Depends on:** M3 (needs real entries to mirror). *Parallel with M4.*
**Git:** branch `automation-m5-mirror` off `feature_play_automation` after M3's merge —
concurrently with M4's branch, same base tip. Merge when exit criteria are
green (including the manual "game still fully playable" check — don't merge
this one while input feels off); rebase if M4 merged first. Both M4 + M5
must be on `feature_play_automation` before M6.

### Tasks

- [ ] **1. New file `src/game/ui/test-mirror.ts`:**

      ```ts
      export function mountMirror(getRoot: () => HTMLElement): void {
        onChange(() => render(getRoot()))   // registry emitter from M2
        // also re-render on scene START/SHUTDOWN so transitions don't
        // leave a stale tree for the frame between events
      }

      function render(root: HTMLElement): void {
        root.replaceChildren(...snapshot().map(toElement))
      }

      function toElement(e: UiSnapshotEntry): HTMLElement {
        const el = document.createElement(
          e.kind === 'button' ? 'button' : 'span')
        el.dataset.testid = e.id
        el.dataset.role = e.kind
        el.dataset.visible = e.visible
        if (e.disabled !== undefined) el.dataset.disabled = String(e.disabled)
        if (e.checked !== undefined) el.dataset.checked = String(e.checked)
        if (e.bounds) el.dataset.bounds = `${e.bounds.x},${e.bounds.y},${e.bounds.w},${e.bounds.h}`
        el.textContent = e.text ?? e.label
        return el
      }
      ```

- [ ] **2. Mount point:** a `<div id="game-mirror" aria-hidden="true">`
      appended to `#game-container` in `main.ts` (unconditional, like
      `__ui` — it ships hidden by default anyway), CSS in `src/style.css`:

      ```css
      #game-mirror { display: none; }        /* hidden mode default */
      body[data-ui-mirror="on"] #game-mirror { display: block; position: absolute; inset: 0; pointer-events: none; }
      ```

      The `display: none` default is intentional: Playwright text
      assertions (`toHaveText`) work on hidden elements; *actions* don't,
      and actions go through `__ui` anyway. The `pointer-events: none`
      rule is the anti-drift guarantee — the mirror can never become a
      second input system.

- [ ] **3. Coalesce bursts:** `replaceChildren` on every register/destroy
      would thrash during a `Panel.rebuild()` (dozens of destroy+create
      pairs in one tick). Batch with `queueMicrotask` — render once after
      the current synchronous burst. Still no timers, no rAF.

- [ ] **4. Spec `tests/e2e/mirror.spec.ts`:**
      - `page.locator('[data-testid="MetaScene.button.start-run"]')`
        exists and `toHaveText('Start Run')` — **without** any
        `page.evaluate`;
      - assert `data-disabled` flips when a button's `setDisabled` is
        called through a real flow (e.g. script-library `Edit` with no
        selection);
      - assert the mirror tree *changes* after a tab switch (old tab's
        entries gone, new panel's present).

### Exit criteria

- [ ] `npx playwright test tests/e2e/mirror.spec.ts` green.
- [ ] Manual: load `/`, toggle `body[data-ui-mirror="on"]` in
      DevTools console, open the Elements panel — the active scene's UI is
      visible as DOM with readable labels.
- [ ] **Gameplay check:** with the mirror mounted (hidden or on), the game
      is fully playable with the mouse — clicks still reach the canvas.
      Verify explicitly; this is the one milestone that could break input.
- [ ] `npm run test` + `npm run build` green.

### Pitfalls

- **Mount inside `#game-container`, not `document.body`** — the two
  existing overlays (`#script-editor`, `#theme-editor`) use `body` +
  `position: fixed`; the mirror is a *scale-aligned* layer and belongs
  with the canvas. (It's hidden by default anyway — position only matters
  when someone turns the overlay on.)
- **Z-index:** don't give the mirror any. It's either `display:none` or
  `pointer-events:none`; stacking above/below the canvas is irrelevant
  until M7.
- **Re-render on scene change, not just registry change** — a scene
  transition destroys objects (registry fires) *and* creates new ones, but
  ordering can leave a one-frame stale tree; the explicit scene-event
  re-render removes the class of bug where tests see the previous scene's
  buttons.

---

## M6 — Test migration + proof

**Goal:** the E2E suite that was written against a DOM that never existed
now passes, and canvas-only UI has coverage it never had.
**Depends on:** M3 minimum; **M4 + M5 PRs must be merged first** (the
rewrite uses `ui(page)` helpers and mirror selectors).
**Git:** branch `automation-m6-test-migration` off `feature_play_automation` only after M4
and M5 have both merged — cutting it earlier guarantees a rebase. This is
the **last required merge** of the core plan; after it lands, `feature_play_automation`
contains the complete Strategy 1 deliverable and you are at the decision
gate. Keep the migration table in the PR description (task 1) — it is the
review artifact for this PR.

### Context you need before touching the spec

`tests/e2e/script-editor.spec.ts` is not a selector-swap job. Its
selectors describe a **different UI than the one that was built**:

| Spec expects | Reality in `src/` |
| --- | --- |
| `button:has-text("Scripts")` tab | Tab is labeled **"Automation"** (`MetaScene.ts:37`) |
| `button:has-text("New Script")` | Library button is **"New"** (`script-library-panel.ts:79`) |
| `button:has-text("Save")` | **No Save button exists** — the editor auto-persists (`persist()` on change) and closes via **"Done"** |
| `button:has-text("Characters")` tab | Character list lives behind **Tavern → Party** |
| `select[name="script-select"]` | Script assignment is **‹ / › cycle buttons** (`character-detail.ts:297–298`) |
| `.trigger-kind-select`, `.target-kind-select`, `.action-source-select` … | The editor uses **chips** (`.se-chip`) and number inputs (`.se-num`), not `<select>`s |
| `.script-library-list`, `.script-library-item button.edit/duplicate/delete` | The library is **canvas** — one selection model plus global **Edit / Copy / Delete** buttons (`script-library-panel.ts:79–112`), not per-row buttons |
| `.validation-error` | Validation shows as… check `script-editor-panel.ts` at implementation time and map accordingly |

**Source of truth for intent:** `docs/manual-test-cases.md` §3.2
("Custom Script Authoring") — the spec's own header cites §3.2.6. Each
test's *flow* is real; its *selectors* are aspirational.

### Tasks

- [ ] **1. Triage the spec file.** Split every test into:
      - **(a) DOM-side steps** (inside `#script-editor`) → rewrite with
        real `.se-*` selectors (they exist — read
        `script-editor-panel.ts`, e.g. `.se-name`, `.se-mini.add`,
        `.se-chip`, `[data-act="done"]`);
      - **(b) canvas-side steps** (tabs, library, character detail) →
        `ui(page).click(...)` with M1 IDs;
      - **(c) steps asserting UI that never existed** (Save button,
        `<select>` script picker) → **redesign the assertion** to match
        actual behavior (close editor → library row shows the name;
        click `›` → character's scriptId changed — observable via snapshot
        or the rendered `scriptName` text entry).
      Keep a migration table in the PR description: old line → new step →
      category (a/b/c).

- [ ] **2. Rewrite `tests/e2e/script-editor.spec.ts`** in place (same
      file name — it's the suite `docs/testing.md` references). Use
      `tests/e2e/helpers.ts` for every canvas interaction. The
      `beforeEach` becomes: goto → wait for `window.game` →
      `ui(page).click('MetaScene.button.automation')`-style navigation →
      open the editor via the library's **New** button → wait for
      `#script-editor` visible.

- [ ] **3. Add `tests/e2e/meta-smoke.spec.ts`:**
      - header shows profile name + `"N gold"` (read via snapshot);
      - navigate all five tab groups; each panel's identifying entry
        appears (`boxes.*`, `party.*`, `equip.*`, …);
      - theme-tab open/close doesn't crash (scene restart path —
        `MetaScene.scheduleThemeApply`).

- [ ] **4. Add `tests/e2e/run-loop.spec.ts`:**
      - Start Run → RunScene → Exit → MetaScene;
      - guard against the known empty-party path (RunScene shows
        "Your party is empty…" — `RunScene.ts:163`) so the spec doesn't
        depend on fixture state; use whatever profile the existing
        fixtures provide (`tests/utils/test-fixtures.ts` is Vitest-side —
        if E2E needs a seeded profile, seed `localStorage` in
        `beforeEach` the same way the app's `SaveManager` reads it; check
        `src/core/save.service.ts` for the key/schema first).

- [ ] **5. Update `docs/testing.md`:** E2E section (selectors, how to run,
      the `ui(page)` helper, the test-ID convention) and the migration
      table rows that claim coverage which now exists.

- [ ] **6. Delete `tests/e2e/m0-spike.spec.ts`** (its assertion is
      subsumed by `meta-drive.spec.ts` / `run-loop.spec.ts`) — or keep it
      if you prefer a named canary; decide and note it in the PR.

### Exit criteria

- [ ] `npx playwright test` — **entire suite green**, locally and in CI.
- [ ] `npm run test` + `npm run build` green.
- [ ] Every rewritten test carries a comment naming the manual-test-case
      it automates (§3.2.x), so `docs/manual-test-cases.md` and the suite
      stay traceable.
- [ ] Coverage claim verified: the M1 coverage walk passes for all 4
      walked scenes (BootScene excluded — transient) *and* at least one
      spec exercises each scene's interactive surface (grep the suite for
      `MetaScene`/`RunScene`/`BattleScene`/`ResultScene`).

### Pitfalls

- **Do not "fix" a failing migrated test by loosening it** — if the flow
  doesn't work through the API, that's an M1–M3 bug (missing tag, wrong
  `invoke`); fix it there. The only legitimate redesigns are category (c)
  above, and they must still assert the *same user-visible outcome*.
- **Auto-persist semantics** — with no Save button, "did it save?" is
  "does the library row / snapshot show it after closing?". Closing is
  `[data-act="done"]` (line 112) or `.se-close`.
- **Dropdown-open state is global-ish** — clicking outside closes an open
  dropdown (`scene.input.on('pointerdown', …)`, `widgets.ts:735`); specs
  that open Tavern must close it (or select an option) before asserting,
  or the next canvas click may be swallowed by the close handler.

---

## ⏸️ — Decision gate (pause here)

**You have stopped at a good place.** M0–M6 delivered: a tested action API,
a read API, layout/visibility data, an inspector-visible mirror, and a
green suite. Decide what's next with real usage data, not speculation:

**Git:** no branch here — this pause happens on `feature_play_automation` with all six
milestone PRs merged and the working tree clean. Record the decision
itself in the PR description of the next branch you cut (this file is
never committed, so it can't carry the record into git); only then cut an
M7/M8 branch if approved. If the outcome is "plan Strategy 2", start that
plan's first branch from this same `feature_play_automation` tip — nothing from M0–M6 is
discarded.

| Signal | Action |
| --- | --- |
| Agent/JS-injection tooling is satisfied; specs are green; inspector shows what you need | **Stop.** Strategy 1 is done. Revisit only if pain accumulates. |
| Playwright authors keep wanting `locator.click()` instead of `ui(page).click()` | Do **M7** (0.5 d) |
| Suite feels one nudge away from fragile (prod leak risk, unenforced tagging) | Do **M8** (0.5–1 d) |
| You need Selenium *without* JS execution, real keyboard/screen-reader accessibility, or the read-only mirror keeps blocking a test you want to write | Re-read [strategy-2-dom-widgets.md](./strategy-2-dom-widgets.md) §6 and plan **Strategy 2** — M1's registry and IDs carry over unchanged |

---

## M7 — *(Optional)* Clickable debug overlay

**Goal:** DevTools-visible **and** natively clickable mirror.
**Depends on:** M5, gate approval.
**Git:** branch `automation-m7-overlay` off `feature_play_automation` **only after the gate
approves it** (M6 merged, decision recorded). One PR at exit criteria.

- [ ] `?ui=1` renders the mirror positioned over the canvas: same
      `#game-mirror` tree, but each node gets
      `position:absolute; left/top/width/height` from `data-bounds`
      transformed game→CSS (reuse M4's transform — **extract it to a
      shared helper**, don't copy the formula).
- [ ] Toggle `pointer-events: auto` on nodes **only** in this mode; keep
      `none` in every other mode (documented in the CSS comment).
- [ ] Spec: `page.getByTestId('MetaScene.button.start-run').click()`
      navigates — i.e. a native click on the mirror node must **not**
      double-fire with the canvas underneath (the node sits above and
      swallows the event; the canvas never sees it — verify by asserting
      exactly one navigation, and check the game still receives clicks on
      *non-mirrored* areas).
- [ ] Exit: green spec + manual play-through with `?ui=1` (no stuck
      buttons, no dead zones over the canvas).

**Known limits (document in the CSS header):** overlay mirrors *visible*
widgets; scroll-clipped rows are positioned at their unclipped
coordinates unless you apply `scrollOffset` at render time (do it — M4's
data is there); dropdown menus and tooltips are canvas-only and may be
covered by mirror nodes while open — acceptable for a debug mode.

---

## M8 — *(Optional)* Hardening

**Goal:** make the guarantees permanent. **Depends on:** gate approval.
**Git:** branch `automation-m8-hardening` off `feature_play_automation` **only after the
gate approves it**; cut it **after M7's PR merges if both were approved**.
One PR at exit criteria — this is the final merge of the entire plan.

- [ ] **No prod-gate audit — by decision.** `window.__ui` ships active in
      production (M0 task 4): `window.game` already does, and one
      ungated code path beats maintaining an audited second one. Don't
      reintroduce a gate "for safety"; revisiting that decision is a
      deliberate plan change, not a hardening task.
- [ ] **CI enforcement:** promote the M1 coverage walk to a *required*
      check with an actionable failure message:

      > `Untagged interactive object in MetaScene: Rectangle(312,88) —
      > call tagInteractive(scene, obj, 'your.id') or add testId to the
      > widget factory call.`

- [ ] **No-timer audit:** grep `test-registry.ts` / `test-mirror.ts` for
      `setInterval` / `requestAnimationFrame` / `setTimeout` — only the
      M5 `queueMicrotask` batching and M4's *test-side* hover delay are
      allowed. Add a comment in each file stating the rule.
- [ ] **Flake pass:** run `npx playwright test --repeat-each=3` twice;
      any flaky spec gets fixed at the root cause (generation waits, not
      timeouts).

---

## Appendix A — Ad-hoc `.setInteractive()` inventory

Tag these with `tagInteractive()` (M1 task 3). **7 more sites live inside
`widgets.ts` factories and are covered by factory tagging — do not
double-tag them.**

| File | Lines | What it is | Suggested ID pattern |
| --- | --- | --- | --- |
| `ui/panels/boxes-panel.ts` | 115 | character cell (tooltip target) | `boxes.cell.{charId}` |
| `ui/panels/equip-panel.ts` | 78 | character row | `equip.row.{charId}` |
| " | 107, 161, 244 | gear/skill/inventory rows | `equip.{slot|skill|gear}.{id}` |
| `ui/panels/level-up-panel.ts` | 59 | modal backdrop | `levelup.backdrop` |
| `ui/panels/apply-panel.ts` | 84, 133 | character + item rows | `apply.row.{id}` |
| `ui/panels/inventory-panel.ts` | 35, 67 | gear + consumable rows | `inventory.row.{id}` |
| `ui/panels/character-detail.ts` | 86 | pencil (rename) — text, not rect | `character.rename` |
| `ui/panels/party-panel.ts` | 65, 75 | party card + name | `party.card.{charId}` |
| `ui/panels/recruitment-panel.ts` | 82, 150 | offer row + skill row | `recruit.row.{id}` |
| `ui/panels/script-library-panel.ts` | 140 | library row (selects) | `script.row.{scriptId}` |
| `ui/panels/shop-panel.ts` | 59, 182, 239 | buy/sell rows | `shop.{buy|sell}.row.{id}` |
| `game/scenes/BattleScene.ts` | 547, 555 | actor card (+ disabled branch) | `battle.card.{actorId}` |
| `game/scenes/ResultScene.ts` | 120 | loot drop row | `result.drop.{i}` |
| `game/scenes/RunScene.ts` | 190 | map node | `run.node.{index}` |
| " | 416, 490 | modal backdrops (items / auto-stop) | `run.modal.{name}.backdrop` |
| " | 442 | item row in Use Items modal | `run.item.{itemId}` |

Handler-pointer audit: note per site whether the callback reads `pointer`
(tooltip hovers in boxes/equip/party/shop read `pointer.worldX` via
`attachTooltip` — but `attachTooltip` listens for `pointerover`, so the
*click* handler can still be argument-free; only pass `fakePointer`
correctly if a `pointerdown`/`pointerup` handler dereferences it).

## Appendix B — Old selector → replacement map (M6)

| Old (in `script-editor.spec.ts`) | Replacement | Category |
| --- | --- | --- |
| `button:has-text("Scripts")` | `ui(page).click('MetaScene…automation')` (tab label "Automation") | b |
| `button:has-text("New Script")` | `ui(page).click('…script…new')` (library "New") | b |
| `button:has-text("Save")` | close via `[data-act="done"]`, then assert persistence | c |
| `button:has-text("Characters")` | Tavern dropdown → "Party" via `__ui.select(...)` | b |
| `select[name="script-select"]` + `selectOption` | `›`/`‹` cycle buttons + assert rendered script name | c |
| `.trigger-kind-select` / `.target-kind-select` / `.action-source-select` / `.filter-*-select` | real `.se-chip` buttons in `script-editor-panel.ts` | a |
| `.trigger-value-input` / `.se-num` equivalents | `page.fill('.se-num', …)` (real class, line 470) | a |
| `.script-library-list` | snapshot: `script.row.*` entries, or mirror `[data-testid*="script.row"]` | b |
| `.script-library-item … button.edit/duplicate/delete` | select row (`script.row.{id}` click) + global Edit/Copy/Delete buttons | b |
| `button:has-text("Add Line")` | the editor's real add controls (`+ add rule`, `+ add`, `+ nested block`) | a |
| `button:has-text("Cancel")` | `.se-close` / `[data-act="done"]` (no Cancel exists) | c |
| `.validation-error` | find the real validation UI in `script-editor-panel.ts`; if none exists, assert the *behavior* (draft not persisted) | c |
| `.character-detail-panel` | mirror/snapshot entries for `character.*` (the detail view is canvas) | b |

**Category key:** (a) real DOM selector exists — swap; (b) canvas-side —
use the API/mirror; (c) UI never existed — redesign the assertion to the
same user-visible outcome, cite the manual test case.

## Appendix C — Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `__ui` is `undefined` in a test | Spec evaluated before `main.ts` mounted the API, or a stale page | `waitForFunction(() => window.__ui)` right after the `window.game` wait (same pattern) |
| `click` returns `not-found` | Scene transition destroyed the object, or ID mismatch after a label change | Re-`snapshot()` after transitions; grep for the label to find the factory call |
| `click` returns `disabled` unexpectedly | Real game state — e.g. Edit with no selection | Assert on it (that's the feature) or drive the enabling flow first |
| Coverage walk reports a widget as untagged after you tagged it | You tagged a *different* object than the interactive one (e.g. container vs hit-rect) | Tag the object that has `input.enabled` — the one the walk flags |
| Mirror shows stale scene entries | Re-render not wired to scene START/SHUTDOWN | Check M5 task 2 wiring; `generation` should have bumped |
| Hover test flaky | Mouse moved before the 150 ms delay, or swept across other targets | Park the mouse, `waitForFunction(__ui.tooltip() !== null)` |
| `cssBounds` off after resize/fullscreen | Cached coordinates | Grep for stored rect values — only `canvas.getBoundingClientRect()` at call time is allowed |
| `npm run build` fails on unused variable | `noUnusedLocals` | Delete it; don't `void x` to silence |
| Duplicate-id console warnings | Same label, two widgets, no explicit `testId` | Add explicit IDs (scheme above) at the factory calls |
