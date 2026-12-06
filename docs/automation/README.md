# Automation-Readable UI — Evaluation Index

The game renders everything to a single `<canvas>` (Phaser 4), so browser
developer tools, Playwright, and Selenium see no DOM structure for the game
UI. This folder contains two implementation reports evaluating how to expose
the UI as inspectable/automatable DOM, **with the explicit goal of enabling
automation through JS injection or tools like Selenium/Playwright**.

| Report | Strategy | One-line summary |
| --- | --- | --- |
| [strategy-1-semantic-mirror.md](./strategy-1-semantic-mirror.md) | **1. Semantic mirror layer** | Keep canvas rendering; generate a parallel DOM tree (test IDs, state, bounds) plus a JS action API that drives the real Phaser objects. |
| [strategy-1-milestones.md](./strategy-1-milestones.md) | **1 — milestone overview** | M0–M8 milestones for Strategy 1, each with exit criteria; decision gate after M6 (~7.5–8.5 days). |
| [strategy-1-build-plan.md](./strategy-1-build-plan.md) | **1 — developer handoff** | Task-level build plan: TOC of milestones, then per-milestone files, code sketches, pitfalls, and verifiable exit criteria for a junior-to-mid developer. |
| [strategy-2-dom-widgets.md](./strategy-2-dom-widgets.md) | **2. Real DOM widgets** | Rebuild interactive controls (buttons, checkboxes, dropdowns) as genuine HTML elements via Phaser's `DOMElement` / DOM container, leaving panels and art on canvas. |

**Recommendation up front:** for automation purposes, Strategy 1 delivers
most of the value at a fraction of the risk (see the comparison at the
bottom of this file). Strategy 2 is worth pursuing only if native-feel
accessibility (focus, keyboard, screen readers) becomes a goal in its own
right.

---

## 1. Current state (as of this writing)

| Fact | Where |
| --- | --- |
| Phaser 4.2.1, `Phaser.AUTO`, 960×540, `Scale.FIT` + `CENTER_BOTH` | `src/game/config.ts` |
| `index.html` contains only `<div id="game-container">` | `index.html` |
| `window.game` is already exposed for tests/console | `src/main.ts` |
| All game UI built from ~7 widget factories + 33 `setInteractive()` sites (26 ad-hoc outside them, 7 factory-internal) | `src/game/ui/widgets.ts`, panels, scenes |
| Two overlays are **already real DOM**: Script Editor (`#script-editor`), Theme Studio (`#theme-editor`) | `src/game/ui/script-editor-panel.ts`, `theme-editor.ts` |
| Panels rebuild (destroy + recreate) their entire content on every store change | `src/game/ui/panels/panel.ts` → `rebuild()` |
| MetaScene fully restarts (tears down all GameObjects) on theme change | `src/game/scenes/MetaScene.ts` → `scheduleThemeApply()` |
| E2E suite exists but targets selectors that are **not present anywhere in `src/`** (`.script-library-list`, `select[name="script-select"]`, `button:has-text("Scripts")`, `.character-detail-panel`) — it was written against a DOM layer that was never built | `tests/e2e/script-editor.spec.ts` |

That last row is worth emphasizing: the automation you want is already
*attempted* in this repo, and it currently has nothing to grab onto. Both
strategies would make those selectors real.

---

## 2. Shared technical constraints (apply to both strategies)

1. **Coordinate space.** The game is a fixed 960×540 logical surface scaled
   with `Scale.FIT` and centered in a full-window flex container
   (`#game-container`, `src/style.css`). Any DOM that must line up with
   canvas pixels has to transform game coordinates → CSS coordinates through
   `canvas.getBoundingClientRect()` (scale = `rect.width / 960`), and re-do
   that math on resize/fullscreen. Phaser's own ScaleManager exposes
   `scale.transformX(pageX)` / `transformY(pageY)` for the inverse mapping.
2. **Churn.** UI objects are destroyed and recreated constantly:
   `Panel.rebuild()` on every store notification, tab switching rebuilds all
   tab buttons, `MetaScene` restarts wholesale on theme edits,
   `BattleScene` rebuilds actor cards every turn, dropdowns and modals are
   transient. Any DOM produced from this must be treated as **disposable
   state**, not as elements with long-lived listeners.
3. **Visibility is not obvious.** Scroll regions bake their content into a
   `DynamicTexture` and set `content.visible = false`
   (`widgets.ts` → `makeScrollRegion`); hidden panels are invisible
   *containers* with live children; clipped/scroll-scrolled items are
   off-screen but present. A naive display-list walk reports elements that
   the player cannot see, and misses elements that are visible via texture.
4. **Phaser 4 lifecycle.** Scenes have no `shutdown()` method — teardown is
   the `SHUTDOWN` event only (see the comment block in `MetaScene.create()`).
   Anything registered globally must unsubscribe there or it leaks across
   scene starts.
5. **Input routing.** The game runs with `input: { windowEvents: false }`
   (`src/game/config.ts`), so Phaser listens on the canvas only. This is
   good news for injection: synthetic events can be targeted precisely, and
   emitting events directly on a GameObject is a proven in-repo pattern —
   `makeScrollRegion` already completes delegated clicks with
   `btn.emit('pointerdown', pointer)`.
6. **Test runner.** Playwright + Chromium against `npm run dev` on
   `localhost:8080` (`playwright.config.ts`; Vite's port is pinned in
   `vite.config.ts`). Selenium is not wired up, but
   everything evaluated here works from plain `executeScript`/`evaluate`
   calls, so Selenium parity is straightforward.

---

## 3. Strategy comparison (detail in each report)

| Dimension | Strategy 1 — Mirror | Strategy 2 — DOM widgets |
| --- | --- | --- |
| Playwright locator ergonomics | Good (via test IDs; actions go through a JS API) | Excellent (native `getByRole('button')`, `.hover()`, `.fill()`) |
| Selenium support | `executeScript` + DOM assertions | Full, native |
| JS injection support | First-class — the primary action path | Incidental |
| Risk to visuals/gameplay | Low — rendering untouched | Medium–high — z-order, modals, scroll, theming |
| Effort to MVP | ~4–6 days | ~8–12 days (controls only); weeks more for full parity |
| Ongoing cost | Small discipline: tag new widgets | Two styling systems to keep in sync |
| Fixes existing broken E2E suite | Yes | Yes |
| Accessibility (keyboard/screen reader) | No (mirror can be made `aria-*` but isn't interactive) | Yes, as a side benefit |
| Drift risk (DOM vs canvas disagreeing) | Yes — mitigated by on-demand generation | No — DOM *is* the UI |

---

## 4. Suggested reading order

1. This file (context + constraints).
2. [strategy-1-semantic-mirror.md](./strategy-1-semantic-mirror.md) —
   recommended path; includes the zero-drift "snapshot + action API" design.
3. [strategy-1-milestones.md](./strategy-1-milestones.md) — the milestone
   overview for Strategy 1: M0–M8, exit criteria per milestone, decision
   gate after M6.
4. [strategy-1-build-plan.md](./strategy-1-build-plan.md) — before writing
   code: the detailed handoff plan with tasks, code sketches, and pitfalls
   per milestone.
5. [strategy-2-dom-widgets.md](./strategy-2-dom-widgets.md) — read for the
   z-order/modal/scroll problem analysis even if you don't choose it.
