# Strategy 1 — Semantic Mirror Layer for Automation

**Goal:** keep the canvas as the single rendering surface, but expose a
parallel DOM representation of the UI (test IDs, roles, text, bounds, state)
that Playwright/Selenium/JS-injection can locate and act on.

**Verdict:** feasible at moderate cost (~4–6 days to MVP), low risk to
gameplay and visuals, and directly unblocks the currently-broken E2E suite
(`tests/e2e/script-editor.spec.ts` targets selectors that don't exist).
The main design decision is **how actions reach Phaser**; the recommended
design (§4) avoids synthetic-event coordinate math almost entirely.

---

## 1. What exists that we build on

- **Widget choke points.** Almost all UI flows through
  `src/game/ui/widgets.ts`: `uiText` (206 call sites), `makeButton` (64),
  `makeDropdown` (2), `makeCheckbox` (2), `makeBadge`, `makePanel`,
  `makeScrollRegion`. Instrumenting ~7 functions covers the majority of the
  UI without touching scene code. The 26 ad-hoc `.setInteractive()` sites
  (cards, list rows, hit rects in panels/scenes — 33 calls in total; the
  7 inside `widgets.ts` are covered by factory tagging) need a
  secondary, opt-in tagging helper.
- **`window.game` already exposed** (`src/main.ts`) — the injection bridge
  for Playwright `page.evaluate()` / Selenium `executeScript()` exists today.
- **Store event bus** — `subscribe()` in `src/core/store.ts` already tells
  us when state (and therefore panel contents) changed; we can hook mirror
  refresh to the same signal the panels use.
- **DOM overlay precedent** — Script Editor and Theme Studio are already
  real DOM with class-based selectors and CSS-variable theming
  (`src/style.css`). The mirror should follow the same conventions
  (`hidden` class toggling, `data-*` attributes) so tests treat both
  surfaces uniformly.

---

## 2. Design

### 2.1 The mirror tree

A single root element appended to `#game-container`:

```html
<div id="game-mirror" data-phaser-mirror aria-hidden="true">
  <span data-testid="MetaScene.text.header-gold" data-role="text"
        data-visible="yes">1250 gold</span>
  <button data-testid="MetaScene.button.party" data-role="button"
          data-disabled="false" data-visible="yes"
          data-bounds="x,y,w,h">Party</button>
  …
</div>
```

Two rendering modes (cheap to support both):

| Mode | Use | Mechanism |
| --- | --- | --- |
| **A. Hidden mirror** (default) | Automation only; zero visual/perf impact | `display: none` — but still queryable via `page.evaluate` and `textContent`; **not** clickable by Playwright's actionability checks (see §5.1) |
| **B. Debug overlay** (opt-in, e.g. `?ui=1` or `F3`) | Devtools inspection, visual debugging, Playwright `.click({force})`-free workflows | absolutely positioned over the canvas, `pointer-events: none` (so it never steals input from Phaser), coordinates transformed game→CSS |

Elements are regenerated **on demand and on invalidation**, not per frame:

- invalidate on: store `subscribe()` callback, scene `CREATE`/`SHUTDOWN`/
  `START` events, `Panel.rebuild()` completion, dropdown open/close,
  `MetaScene.showTab()`.
- generation is cheap: walk the active scene's display list once, emit a
  flat list of tagged nodes with computed world bounds
  (`getWorldTransformMatrix()` / `getBounds()`), diff against the last
  snapshot, patch the DOM.

### 2.2 Tagging: two layers, both needed

1. **Factory-level tagging (primary).** Add an optional `testId` (and
   derived defaults) to widget options:

   ```ts
   makeButton(scene, x, y, label, onClick, { testId: 'MetaScene.button.party' })
   ```

   Default test IDs when not supplied: `"{scene}.{kind}.{slug(label)}"` —
   deterministic, readable, e.g. `MetaScene.button.start-run`. The factory
   also records `{ testId, kind, label, gameObject, hit, isEnabled, getText,
   getBounds }` in a per-scene **registry** (a `Map` on the scene, cleaned
   on `SHUTDOWN` — Phaser 4 has no `shutdown()` method, per the comment in
   `MetaScene.create()`).

2. **Registry-level tagging (secondary)** for the 26 ad-hoc interactive
   objects (33 `.setInteractive()` sites total; 7 are factory-internal):
   a tiny helper

   ```ts
   tagInteractive(obj, 'battle.card.' + actorId)
   ```

   called next to each existing `.setInteractive()` line. Coverage can be
   verified with a lint-style test that asserts every interactive GameObject
   in a scene walk has a tag (fail-on-untagged in CI once migrated).

### 2.3 Reading state (assertions)

Playwright/Selenium assertions read from the mirror, which reads from the
registry:

- **Text:** `registry.get(id).getText()` → live Phaser `Text.text`
  (authoritative, includes dynamic updates like `headerGold.setText(...)`).
- **Bounds:** world AABB in game coordinates, plus `data-bounds` in CSS
  coordinates when the overlay mode is on.
- **State:** `data-disabled` (from `Button.setDisabled`), `data-checked`
  (checkbox), `data-visible` (respecting *ancestor* container visibility —
  see §5.3), `data-scroll-offset` for scroll regions.
- **Snapshot API** for bulk assertions and for tests that prefer JSON:

  ```js
  // page.evaluate / executeScript
  window.__ui.snapshot()          // → { id, kind, text, bounds, disabled, … }[]
  window.__ui.get('MetaScene.button.party')
  ```

### 2.4 Acting (the important part)

Two action paths; **both should ship** because they serve different tools:

**Path A — JS action API (recommended primary; works identically in
Playwright `evaluate` and Selenium `executeScript`):**

```js
window.__ui.click('MetaScene.button.party')      // invokes the registered onClick / emits pointerdown on the hit rect
window.__ui.setChecked('run.auto-advance', true)
window.__ui.select('MetaScene.dropdown.tavern', 'party')
window.__ui.setText('profile.name-input', 'Alice')   // for DOM inputs if any
```

Why this is the right primary path:

- **No coordinate math, no `Scale.FIT` transform, no synthetic-event
  plumbing.** `makeButton`'s `onClick` closure is already captured by the
  factory — the registry can simply call it (or, for parity with real
  input, `hit.emit('pointerdown', fakePointer)` — the exact trick
  `makeScrollRegion` already uses for delegated clicks, so hover/tooltip
  side-effects still fire).
- It is immune to overlay z-order, scroll clipping, and visibility
  problems entirely — the action reaches the real handler.
- Deterministic: no reliance on pointer position, no actionability waits.

**Path B — real pointer events at mapped coordinates (secondary; needed to
test hover/tooltip/drag behavior):**

```ts
const box = await page.evaluate(id => window.__ui.cssBounds(id), 'battle.card.c_knight');
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);  // triggers tooltip after 150ms
```

`cssBounds()` applies `canvas.getBoundingClientRect()` + the FIT scale.
This exercises the genuine Phaser input pipeline (hover states, tooltip
delay of 150ms in `tooltip.ts`, drag-scroll in `makeScrollRegion`).

**Playwright ergonomics** with the hidden mirror are still good:

```ts
await page.evaluate(() => window.__ui.click('MetaScene.button.party'));
await expect(page.locator('[data-testid="MetaScene.text.header-gold"]')).toHaveText('1250 gold');
```

…or with the debug overlay on, plain `page.getByTestId('MetaScene.button.party').click()`.

---

## 3. Implementation plan

| Phase | Work | Est. |
| --- | --- | --- |
| **P1 — Registry + tagging** | `src/game/ui/test-registry.ts` (per-scene Map, SHUTDOWN cleanup); thread `testId` through `widgets.ts` (7 factories, ~700 lines); `tagInteractive()` helper; tag the 26 ad-hoc sites | 2–3 days |
| **P2 — Snapshot + action API** | `window.__ui` global (snapshot/get/click/…); visibility+bounds computation; store/scene invalidation hooks | 1–2 days |
| **P3 — Mirror DOM** | `#game-mirror` generation + diffing; hidden mode; CSS-coordinate transform | 1 day |
| **P4 — Debug overlay mode** | `?ui=1` toggle, CSS for overlay mode, `pointer-events: none` | 0.5 day |
| **P5 — Test migration** | Rewrite `tests/e2e/script-editor.spec.ts` selectors; add a MetaScene smoke spec (tabs, header gold, panel switching) as proof of value | 1 day |

Total to MVP (P1–P3 + migrated suite): **~4–6 days**. P4/P5 optional but
cheap.

Suggested file layout:

```
src/game/ui/test-registry.ts      # tag storage, snapshot, action API
src/game/ui/test-mirror.ts        # DOM generation (ships hidden by default)
src/main.ts                       # mount window.__ui (unconditional — active in prod)
tests/e2e/helpers.ts              # ui(page).click(id), ui(page).text(id)
```

---

## 4. Why "on-demand generation" beats "live DOM mirror"

A tempting alternative is a *continuous* mirror: a DOM element per widget,
kept in sync every frame. Reject it:

- **Per-frame DOM writes for ~200+ nodes** fight the compositor and cost
  frame time for zero player value.
- **Stale-listener hazard:** mirrored elements with their own listeners
  become a second input system that can disagree with Phaser (double-fires,
  ghost clicks after rebuild). The mirror must be strictly read-only for
  input (`pointer-events: none`), with actions routed through the registry.
- On-demand generation (`snapshot()` builds/patches from the registry,
  which is updated synchronously at widget-construction time) is always
  consistent with what was *built*; visibility/bounds are computed at read
  time from live GameObjects.

---

## 5. Potential problems & mitigations

### 5.1 Playwright actionability on hidden/`pointer-events: none` elements
`page.click()` fails on `display:none` elements and on elements that don't
receive pointer events ("element does not receive pointer events" /
intercepted-by-another-element errors).
**Mitigation:** make `window.__ui.click()` the documented primary path and
ship Playwright helpers (`tests/e2e/helpers.ts`) so specs never call
`page.click` on mirror nodes directly; offer the `?ui=1` overlay mode for
tests that genuinely want native clicks (it uses `pointer-events: none` +
`force:false`… note: overlay elements *are* hit-testable for Playwright
only if `pointer-events: auto` — so overlay mode should default to
`pointer-events: none` for gameplay safety and expose an explicit
`data-clickable` opt-in for elements where native clicking is desired).
Actually simpler: in overlay mode set `pointer-events: none` everywhere and
still route clicks through `__ui` — Playwright's `locator.click()` can be
replaced by `locator.tap`-style evaluate wrappers; assertions (the common
case) work natively either way.

### 5.2 Drift between mirror and canvas
If the registry misses a widget (new ad-hoc `.setInteractive()` site not
tagged), tests silently stop covering it, or worse, assert on a stale
element.
**Mitigation:** CI test that walks each scene's display list and fails if
any interactive GameObject lacks a tag (the walk uses the same traversal as
`makeScrollRegion.findButtonAt`, which already recurses containers);
`data-bounds` sanity check (mirror bounds ⊆ canvas rect); regenerate
snapshot on invalidation rather than caching.

### 5.3 Visibility is ancestor-dependent and texture-based
- A child inside `container.setVisible(false)` (panel switching in
  `MetaScene.showTab`) is invisible even though `obj.visible === true`.
- Scroll-region content is `visible = false` by design and rendered via
  `DynamicTexture` — it *looks* visible but the GameObject flag says
  otherwise (`widgets.ts` documents this; input is delegated through
  `layer`).
**Mitigation:** compute visibility by walking the *container chain* to the
root AND special-casing scroll regions: an object inside a scroll region is
"visible" iff its transformed rect intersects the region viewport after
`scrollOffset()`. Encode as `data-visible="true|false|clipped"` so tests
can assert deliberately.

### 5.4 Bounds under `Scale.FIT`, fullscreen, and camera transforms
Game coordinates (960×540) ≠ CSS pixels. Fullscreen toggling
(`src/core/fullscreen.ts`, the Fullscreen button in MetaScene) and window
resizes re-fit the canvas continuously.
**Mitigation:** never cache CSS coordinates; compute at read time via
`getBoundingClientRect()` on the canvas (single source of truth). Expose
both coordinate spaces in the API (`bounds()` → game coords,
`cssBounds()` → viewport (CSS) coords) and document which to use
(`page.mouse.move()` takes viewport coords — never add scroll offset;
assertions on layout need game coords).

### 5.5 Churn: rebuilds, scene restarts, transient UI
`Panel.rebuild()` destroys content on *every* store change; theme edits
restart `MetaScene` entirely; dropdown menus exist only while open; modals
(RunScene item picker, auto-advance dialog) are transient.
**Mitigation:** registry entries are created/destroyed with the GameObjects
themselves (hook factory construction + GameObject `destroy` event —
Phaser emits `destroy`, already used in `makeScrollRegion`). No manual
cleanup lists. Snapshot API returns only live entries (`obj.active`).
Tests must re-query after actions that rebuild (helpers can auto-retry on
`snapshot()` generation counter bump — expose `window.__ui.generation`).

### 5.6 Hover/tooltip behavior needs real pointer events
Tooltips (`attachTooltip`, 150ms delay, hover-only) can't be triggered by
calling `onClick`. Drag-scroll in scroll regions likewise.
**Mitigation:** Path B (§2.4) — `cssBounds()` + `page.mouse.move()`. This
is genuinely valuable coverage: it tests the real input pipeline, not a
shortcut.

### 5.7 Duplicate labels and non-unique text
Many buttons share labels ("Close", "›", "+") across panels; `has-text`
selectors are ambiguous (already a latent problem in the existing spec).
**Mitigation:** test IDs are structural (`scene.kind.slug`), never
label-only; labels are display data. Where panels rebuild rows in loops,
tags include stable domain IDs (`boxes.slot.3`, `battle.card.c_knight`).

### 5.8 Text truncation and rich content
`truncate()` is applied in several panels (boxes, party) — the GameObject's
`text` holds the full string while the canvas shows a shortened one; badges
are separate objects; HP bars are text + rectangles.
**Mitigation:** mirror exposes `text` (raw) and `textDisplayed`
(truncated) where the factory applies truncation; composite widgets (card =
name + bar + badges) are registered as a single logical node with child
sub-nodes, matching how a human would describe them.

### 5.9 One global surface — ships active by design
Exposing `window.__ui` in production is a deliberate decision, not an
oversight: `window.game` already ships unconditionally, the game is
single-player with no server authority, and one ungated code path beats
building, testing, and auditing a gated variant.
**Decision:** mount unconditionally (M0). The only `?ui=1` switch left is
M7's overlay *mode*, which changes input routing and must stay opt-in.

### 5.10 Selenium parity
Selenium has no `evaluate`-with-retry niceties and no auto-waiting.
**Mitigation:** the action API is plain synchronous JS returning JSON —
ideal for `executeScript`. Ship a thin `UiDriver` page-object in the test
layer (`click(id)`, `text(id)`, `waitForGeneration(n)`) so specs read the
same regardless of tool. Note: if Selenium must *click* (not inject), only
the `?ui=1` overlay with `pointer-events: auto` on tagged elements works —
decide this deliberately (§5.1).

---

## 6. What success looks like

1. `window.__ui.snapshot()` lists every interactive element of the active
   scene with ID, text, bounds, and state — inspectable from any tool.
2. `tests/e2e/script-editor.spec.ts` passes with rewritten selectors
   (proving the existing suite's intent), plus a new MetaScene smoke spec
   that exercises canvas-only UI (tab switching, header gold, panel
   refresh) — coverage that **does not exist at all today**.
3. Hover/tooltip and drag-scroll tests run through real pointer events at
   mapped coordinates.
4. Zero change to rendering, input routing, or frame budget in the default
   (DEV-off) configuration.
