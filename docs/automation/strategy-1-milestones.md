# Strategy 1 — Milestones

An incremental, test-gated build plan for the semantic mirror layer
([strategy-1-semantic-mirror.md](./strategy-1-semantic-mirror.md)).
Every milestone ends with a runnable check; the plan is ordered so that
**automation capability lands before polish**, and there is an explicit
decision gate where you can stop.

**Estimated total (M0–M6): 7.5–8.5 focused days.**
**Core automation usable after M3 (~4.5–5.5 days).**

| # | Milestone | Est. | Delivers |
| --- | --- | --- | --- |
| M0 | Vertical spike | 0.5 d | One button, one API call, one green test |
| M1 | Registry + full tagging | 2–3 d | Every interactive widget has a stable test ID |
| M2 | Read API | 1 d | `window.__ui.snapshot()` / `.get()` |
| M3 | Action API | 1 d | `window.__ui.click()` etc. — **automation works** |
| M4 | Bounds + visibility + hover | 1 d | Real pointer events at mapped coordinates |
| M5 | Mirror DOM | 1 d | Element inspector shows the UI tree |
| M6 | Test migration + proof | 1 d | Broken E2E suite rewritten and green |
| ⏸️ | **Decision gate** | — | **Pause here, evaluate, possibly done** |
| M7 | *(Optional)* Clickable debug overlay | 0.5 d | Native `getByTestId().click()` mode |
| M8 | *(Optional)* Hardening | 0.5–1 d | Prod gating, CI coverage guard |

---

## M0 — Vertical spike (0.5 day)

**Goal:** prove the riskiest assumption before mass instrumentation — that
a widget's `onClick` can be captured at construction and invoked later by
ID, and that a Playwright test can drive the game through it.

Work:

1. Minimal registry (`src/game/ui/test-registry.ts`): a `Map` keyed by
   test ID, entries `{ id, kind, label, sceneKey, invoke? }`, stored
   per-scene, self-cleaning on GameObject `destroy` (use the same event
   `makeScrollRegion` already listens to).
2. Tag exactly one control: the **Start Run** button in `MetaScene`
   (`{ testId: 'MetaScene.button.start-run' }` threaded through `makeButton`'s
   opts — the opts pass-through already exists).
3. Mount an unconditional `window.__ui = { click(id) }` (ships active in
   production — decision; no env gate to maintain).
4. One Playwright spec: `click('MetaScene.button.start-run')` → assert the Run
   scene is active (`window.game.scene.isActive('RunScene')`).

Exit criteria:

- `npx playwright test` green for the spike spec.
- Spike code is written so it **survives into M1** (this is the real
  registry, just barely populated — not a throwaway).

Pause check: if the thunk-capture approach hits a wall here (e.g. a widget
type whose action can't be invoked without a real `Pointer`), re-evaluate
the strategy now — cost so far half a day.

---

## M1 — Registry + full tagging (2–3 days)

**Goal:** every interactive element in the game has a stable, structural
test ID. This is the foundation everything else reads from.

Work:

1. Thread `testId?: string` through all 7 `widgets.ts` factories
   (`uiText`, `makeButton`, `makeCheckbox`, `makeDropdown`, `makeBadge`,
   `makePanel`, `makeScrollRegion` — tag the ones tests will target).
2. Default ID scheme when not supplied:
   `"{scene}.{kind}.{slug(label)}"` — e.g. `MetaScene.button.start-run`.
   IDs are **structural, never label-only** (many buttons share labels
   like "Close", "›", "+").
3. Loop-generated rows get domain-stable IDs: `boxes.slot.3`,
   `battle.card.c_knight`, `script.row.{id}` — not positional-only.
4. `tagInteractive(obj, id)` helper for the **26 ad-hoc
   `.setInteractive()` sites** (cards, list rows, hit rects — 33 calls in
   total; the 7 inside `widgets.ts` are covered by factory tagging);
   apply across all panels and scenes.
5. Duplicate-ID detection: registration in DEV warns/fails fast.

Exit criteria:

- New Playwright spec `tests/e2e/ui-coverage.spec.ts` walks the display
  list of each scene (via `page.evaluate` over `window.game`) in its
  resting state and asserts: **every object with `input.enabled` has a
  registry tag, and no IDs collide.**
- Coverage spec green for Meta/Run/Battle/Result — BootScene is excluded
  (transient splash that starts MetaScene and stops itself); the build
  plan's M1 task 7 spells out the deterministic route into each scene.

Note: this walk must run in the browser (Phaser objects don't exist under
Vitest's node environment) — hence Playwright, not Vitest.

---

## M2 — Read API (1 day)

**Goal:** tests can *ask* the game what exists and what it says.

Work:

1. `window.__ui.snapshot()` → JSON array of
   `{ id, kind, label, text, disabled, visible, bounds }`.
2. `window.__ui.get(id)` → single entry; `.generation` counter that bumps
   on every registry rebuild (lets tests wait out churn).
3. Invalidation hooks: store `subscribe()`, scene `CREATE`/`SHUTDOWN`/
   `START` events (Phaser 4 has no `shutdown()` method — use events, per
   the existing comment in `MetaScene.create()`).
4. Mounted unconditionally — decision: the automation API ships active
   in production (`window.game` already does; no gate to build, test, or
   audit).

Exit criteria:

- Spec: read `MetaScene.text.header-gold` text via API (explicit testId —
  its label is dynamic); mutate state through a
  store action; assert the API reflects the new value.
- Spec: `generation` bumps after a panel rebuild (`Panel.rebuild()` runs
  on every store change).

---

## M3 — Action API (1 day) — **core automation milestone**

**Goal:** tools with JS access can drive the whole game. After this
milestone, the primary automation path works end-to-end.

Work:

1. `window.__ui.click(id)` — invoke the captured thunk, or
   `hit.emit('pointerdown', pointer)` for widgets that listen on the hit
   rect (the exact pattern `makeScrollRegion` already uses for delegated
   clicks — hover/tooltip side-effects still fire).
2. `setChecked(id, bool)` (checkbox), `select(id, option)` (dropdown:
   open + pick by label), `setText(id, str)` (the already-DOM inputs in
   `profile-panel`/`party-panel`).
3. Test helpers (`tests/e2e/helpers.ts`): `ui(page).click(id)`,
   `ui(page).text(id)` with auto-retry on `generation` bump — so specs
   don't hand-roll wait-for-churn logic.

Exit criteria:

- Spec drives MetaScene entirely through the API: switch Tavern → Armory
  dropdown groups, open the Party panel, toggle something stateful —
  asserting via `snapshot()` after each step. **Zero coordinate math, zero
  canvas clicks.**
- The same spec would run unchanged under Selenium `executeScript` (API
  is synchronous-JSON by design — keep it that way).

⏸️ **Soft checkpoint:** automation via JS injection is now real. If your
agent tooling only ever needed JS-level driving, you could stop after
polishing M6 and skip M4/M5 — see the decision gate.

---

## M4 — Bounds + visibility + hover (1 day)

**Goal:** support assertions about *layout* and behaviors that require
genuine pointer input (tooltips, drag-scroll).

Work:

1. `bounds(id)` → world AABB in **game coordinates** (960×540) via
   `getWorldTransformMatrix()`.
2. `cssBounds(id)` → **viewport (CSS) coordinates** (what
   `page.mouse.move()` takes — never add scroll offset) via
   `canvas.getBoundingClientRect()` + FIT scale — computed at read time,
   never cached (fullscreen/resize re-fit continuously).
3. Visibility computation: walk the **container chain** (a child of
   `container.setVisible(false)` is invisible even though
   `obj.visible === true`), plus the scroll-region special case (content
   is `visible=false` by design and baked into a `DynamicTexture` —
   report `data-visible` as `true | false | clipped` with
   `scrollOffset()` applied).
4. Hover helper: `ui(page).hover(id)` → `page.mouse.move()` to
   `cssBounds()` center.

Exit criteria:

- Spec: hover a tooltip-attached target (e.g. a battle action button —
  `attachTooltip` at `BattleScene.ts:662`) and assert the tooltip appears
  after its 150 ms delay (`tooltip.ts` `TOOLTIP_DELAY`).
- Spec: assert `bounds()` of the header gold text sits inside the canvas
  rect under the default window size **and** after a resize.

---

## M5 — Mirror DOM (1 day)

**Goal:** the original complaint — "the element inspector only sees a
canvas" — is fixed. Also enables standard locator-style assertions.

Work:

1. `#game-mirror` root inside `#game-container`, generated from the
   registry: `data-testid`, `data-role`, `data-state` (disabled/checked),
   `data-bounds`, `data-visible`.
2. **Read-only by design:** `pointer-events: none` everywhere — the
   mirror never becomes a second input system; actions stay on
   `window.__ui` (this is the anti-drift rule).
3. Regenerate/patch on invalidation (not per frame); text nodes read
   live from `Text.text` at generation time.
4. Default hidden (`display: none`) — assertions like
   `toHaveText` still work on hidden elements; only *actions* require
   visibility, and actions go through the API anyway.

Exit criteria:

- Manual: DevTools Elements panel shows the full UI tree of the active
  scene with readable labels.
- Spec: `expect(page.locator('[data-testid="MetaScene.text.header-gold"]')).toHaveText(/gold/)`
  passes **without** `page.evaluate`.

---

## M6 — Test migration + proof (1 day)

**Goal:** turn the currently-impossible suite into a passing one, and
prove canvas UI is now covered at all (today it has **zero** E2E coverage).

Work:

1. Rewrite `tests/e2e/script-editor.spec.ts`: its canvas-side selectors
   (`.script-library-list`, `button:has-text("Scripts")`,
   `select[name="script-select"]`, `.script-library-item`) → `__ui` API /
   mirror test IDs; its already-real DOM selectors (`#script-editor`,
   `.se-*`) stay as-is.
2. New specs:
   - **Meta smoke** — tab switching, header state, panel refresh.
   - **Run navigation** — Start Run → RunScene → back, via API only.
3. Update `docs/testing.md` (its E2E section currently documents selectors
   that don't exist) and add the ID-naming convention so future widgets
   get tagged correctly.

Exit criteria:

- `npx playwright test` fully green in CI.
- Coverage report: every scene's interactive surface reachable from a
  spec (ties back to M1's coverage walk).

⏸️ **Decision gate — pause here (end of M0–M6, ~7.5–8.5 days).**

Evaluate with real usage:

- **Stop here** if: agent/JS-injection tooling is satisfied, specs are
  green, mirror satisfies inspection needs. Strategy 1 is "done."
- **Do M7** if: Playwright users keep reaching for native `.click()` on
  elements and the evaluate-wrapper feels clunky.
- **Consider Strategy 2** if: you need Selenium-without-JS, real
  keyboard/screen-reader accessibility, or the mirror's read-only nature
  repeatedly gets in the way of a test you want to write. Re-read
  [strategy-2-dom-widgets.md](./strategy-2-dom-widgets.md) §6 — M1's tag
  registry carries over unchanged.

---

## M7 — *(Optional)* Clickable debug overlay (0.5 day)

`?ui=1` renders the mirror positioned over the canvas (transformed
game→CSS), for DevTools visibility *and* native locators.

- Default `pointer-events: none` (gameplay safety); opt-in per-element
  hit-testing only if a spec genuinely needs `locator.click()`.
- Exit: `page.getByTestId('MetaScene.button.start-run').click()` works in
  overlay mode with no API involvement.

## M8 — *(Optional)* Hardening (0.5–1 day)

- No prod-gate audit — by decision `window.__ui` ships active in
  production (M0); the build plan's M8 records the decision.
- Promote M1's coverage walk to a required CI check with a clear failure
  message ("interactive object X in Scene Y has no testId — call
  tagInteractive()").
- Perf spot-check: registry/snapshot cost is read-time only; confirm no
  per-frame work exists (grep for timers in `test-registry.ts` /
  `test-mirror.ts`).

---

## Dependency graph

```
M0 ─► M1 ─► M2 ─► M3 ─┬─► M4 ─► M6
                      ├─► M5 ─► M6 ─► ⏸️ decision gate ─► M7 / M8 / Strategy 2
                      └─► (M4, M5 parallelizable)
```

M4 and M5 are independent of each other once M3 exists; both feed M6.
