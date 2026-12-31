# Strategy 2 — Real DOM Widgets via Phaser DOM Elements

**Goal:** rebuild interactive controls (buttons, checkboxes, dropdowns,
text inputs) as genuine HTML elements so that Playwright/Selenium see and
drive them natively — `getByRole('button', { name: 'Start Run' })`,
`.hover()`, `.fill()`, real focus and keyboard events — while panels, art,
portraits, and battle animation stay on canvas.

**Verdict:** technically well-supported by Phaser 4 (verified against the
installed `phaser@4.2.1` sources), but it is a **UI-layer rewrite with
gameplay-adjacent risk**, not a test hook. Expect ~8–12 days for the
controls-only MVP and real ongoing cost in dual styling systems. Choose it
only if native accessibility/keyboard support is itself a goal; for pure
automation, Strategy 1 gets 90% of the value for ~40% of the cost and risk.

---

## 1. What Phaser gives us (verified in `phaser@4.2.1`)

- **`this.add.dom(x, y, element, style, text)`** — a `DOMElement` game
  object bound to a real `HTMLElement` (`node`), positioned in world space,
  synced to camera/scroll each render (`DOMElementCSSRenderer` sets
  `transform`, `zIndex = depth`, `pointerEvents`).
- **DOM container requirement:** DOM elements are inserted into a container
  div that the game must create at boot:

  ```ts
  // src/game/config.ts — required addition
  new Phaser.Game({
    …,
    dom: { createContainer: true },   // needs `parent` (already 'game-container')
  })
  ```

  The container is sized to the canvas and **re-scaled by ScaleManager on
  every resize** (`domStyle.transform = 'scale(…)'` in the ScaleManager),
  so `Scale.FIT` + `CENTER_BOTH` are handled for us — DOM children inside
  it stay aligned with canvas pixels automatically.
- **`pointer-events` defaults to `none` on the container**
  (`dom.pointerEvents` config default `'none'`), and each `DOMElement`
  re-enables its own (`pointerEvents` property, default `'auto'`). So
  non-widget areas of the screen keep passing clicks through to Phaser —
  critical, since most of the screen is canvas.
- **Input is native-only:** Phaser docs in the shipped source state DOM
  elements "cannot be enabled for input" — you attach real listeners with
  `element.addListener('click')` / plain `addEventListener`. That is
  exactly what makes them automation-friendly: standard DOM events,
  standard actionability, standard `:hover`.
- **Constraints called out by Phaser itself:**
  - all DOM elements from all scenes share one container — **you cannot
    interleave DOM and canvas in the display list** (no sprite between two
    DOM widgets; a DOM widget is always fully above or fully below the
    whole canvas);
  - nesting in containers works only **one level deep**;
  - camera-size changes beyond canvas size don't clip DOM correctly;
  - recommended single camera per scene (the game uses one — fine).

---

## 2. Design

### 2.1 What to convert (controls only — the 80/20)

| Convert to DOM | Keep on canvas |
| --- | --- |
| `makeButton` (64 call sites) | `makePanel` / `makeSubpanel` (stone frames, textures) |
| `makeCheckbox` (2) | `uiText` labels, badges, HP/MP bars |
| `makeDropdown` (2) | scroll-region *frames/thumb* (content too — see §4.3) |
| text inputs (`profile-panel`, `party-panel` `createElement('input')` — already DOM, just move into the layer) | portraits, sprites, battle animation, tooltips (initially) |

Because every call site already goes through the widget factories with a
stable signature, **call sites don't change** — the factories return
`{ container, hit, setDisabled, setLabel, destroy }` where `container`
becomes a thin adapter over an `HTMLButtonElement` (Phaser `DOMElement`
wrapping it) and `hit` becomes a shim object that still supports
`.on('pointerover'|'pointerout'|'pointerdown')` by re-dispatching to
Phaser-style events, so existing tooltip wiring
(`attachTooltip(this, btn.hit, tooltip)` in `BattleScene.ts:662`) keeps
working.

### 2.2 Markup and semantics

```html
<button type="button" class="ui-btn ui-btn--accent"
        data-testid="MetaScene.button.party"
        aria-disabled="false">Party</button>
```

- Real `<button>` → `getByRole('button', { name: 'Party' })` works with
  zero custom selectors; disabled state maps to the native `disabled`
  attribute (Playwright's `toBeDisabled()`), replacing the closure-based
  `setDisabled` visual-only state — a genuine improvement.
- Test IDs: same structural scheme as Strategy 1
  (`scene.kind.slug`), passed through the existing factory `opts`.
- Keyboard: native tab order and Enter/Space activation come free
  (Phaser buttons today have no keyboard support at all).

### 2.3 Styling

Buttons are currently drawn as rounded rectangles + stroke + centered
display-font text (`widgets.ts:144–219`) with theme colors from
`src/game/ui/theme.ts`. DOM equivalents need a CSS layer:

- add `--game-*` CSS custom properties mirroring `THEME.colors`
  (the repo already does exactly this for the two overlays —
  `--te-*` / `--se-*` set via `setProperty` in `theme-editor.ts:108` and
  `script-editor-panel.ts:151`), updated on `setTheme()`;
- a `ui-btn` stylesheet reproducing radius, border, hover/active/disabled
  states (the canvas version swaps fill colors on `pointerover` — CSS
  `:hover` replaces that code);
- fonts are already loaded as webfonts (`EB Garamond`, `IM Fell English`
  in `index.html`) and usable directly in CSS.

### 2.4 Event wiring

```ts
node.addEventListener('click', () => { if (!disabled) onClick() })
node.addEventListener('pointerenter', …)   // for attachTooltip, preserves 150ms delay via setTimeout
```

Hover/tooltip logic moves from Phaser `pointerover` to native
`pointerenter`/`pointerleave` with the same delay/payload contract, so
`tooltip.ts` needs a small adapter (`attachTooltipDom(target, payload)`),
not a rewrite.

---

## 3. Implementation plan

| Phase | Work | Est. |
| --- | --- | --- |
| **P1 — Plumbing** | `dom: { createContainer: true }` in `config.ts`; `--game-*` CSS vars wired to `setTheme()`; `ui-btn` / `ui-checkbox` / `ui-dropdown` stylesheets; container debugging | 1 day |
| **P2 — `makeButton` → DOM** | Factory rewrite + `hit` event-shim; `data-testid` plumbing; disabled via native attribute; port 64 call sites' *visual* expectations (width/height opts stay) | 2–3 days |
| **P3 — Scroll-region interop** | Buttons inside `makeScrollRegion` content are the hard case (§4.3) — either keep those specific buttons on canvas or lift them into the DOM layer with manual offset sync | 2 days |
| **P4 — `makeCheckbox`, `makeDropdown` → DOM** | Dropdown popup becomes a positioned `<ul>` (closes on outside click natively); checkbox becomes `<input type=checkbox>` + label | 1–2 days |
| **P5 — Tooltip adapter** | `attachTooltipDom` + bounds via `cssBounds()`; verify hover tests | 1 day |
| **P6 — Z-order/modal audit** | Explicit rules for DOM-vs-canvas layering (§4.1); audit every transient overlay (RunScene modals, level-up panel, battle result panel, combat log) | 1–2 days |
| **P7 — Test migration** | Rewrite E2E selectors to `getByRole` / `getByTestId`; port the existing script-editor spec | 1 day |

Total to MVP (controls, no full parity): **~8–12 days**, plus the ongoing
dual-styling cost. Full parity (all text/labels/badges as DOM) would be a
multi-week re-architecture and is explicitly **not** recommended.

---

## 4. Potential problems & mitigations

### 4.1 Z-order: DOM is all-above, always (the biggest structural issue)
Phaser's DOM container sits above the entire canvas (or entirely below it
with `behindCanvas: true` — not usable here). Consequences:

- **Canvas-drawn transient overlays that must appear *over* DOM buttons**
  cannot: tooltips (depth 900), dropdown popups if kept on canvas, modal
  dim layers (`RunScene` `dim.setInteractive()` at lines 416/490), the
  battle-result panel, floating damage numbers. A tooltip near a DOM button
  would render *underneath* it.
- **Canvas modals that must *block* DOM buttons underneath** — clicking
  through a dimmed backdrop onto a live DOM button beneath it — breaks the
  modal contract. RunScene's item-picker and auto-advance-stop dialogs,
  and the level-up panel, dim the canvas while underlying buttons remain
  natively clickable in the DOM layer.

**Mitigations (all partial):**
1. Convert the transient overlays' *interactive* parts to DOM too (modals
   become DOM dialogs — arguably better, but expands scope beyond
   "controls only");
2. or programmatically toggle `pointer-events: none` + `hidden` on the
   whole widget layer whenever a canvas modal opens — requires every modal
   site to call into the layer (new coupling, easy to forget);
3. or place the DOM container *behind* the canvas and give up DOM widgets
   for anything the canvas paints over (defeats the purpose for most of the
   UI).

Each modal/overlay in the repo (RunScene ×2, level-up, combat log,
battle result, town select, script/theme overlays already DOM) must be
individually audited. This is the main source of the 1–2 day P6 estimate
and the main regression risk after ship.

### 4.2 Input pipeline split-brain
After conversion, some clicks go to DOM listeners and some still go to
Phaser's canvas pipeline (cards, list rows, scroll drag, wheel). Risks:

- **Double-firing** where a DOM button sits over an interactive canvas
  object (the DOM container swallows the event, so actually the reverse —
  canvas objects under DOM widgets silently stop receiving input; the
  `layer`-based hit delegation in `makeScrollRegion` searches *canvas*
  objects and will never see a DOM child);
- **Wheel/drag conflicts:** scroll regions listen for `wheel` on their
  canvas `layer`; a DOM widget hovering over the region intercepts wheel
  events (container is `pointer-events: none`, but individual widgets are
  `auto`) — scrolling over a button inside a list stops working unless the
  widget forwards `wheel` to the canvas beneath;
- `input.windowEvents: false` (already set) keeps Phaser scoped to the
  canvas, which helps isolation, but the two systems must agree on *what
  is covered by what*.

**Mitigation:** a single z-index/coverage contract documented in one place
(§4.1), plus wheel-forwarding in the widget base class
(`node.addEventListener('wheel', e => canvas.dispatchEvent(...))` with
`passive: false` preserved). Add E2E tests specifically for "scroll list
with a button under the cursor" and "click a canvas row behind a DOM
button".

### 4.3 Scroll regions are the hardest case
`makeScrollRegion` (widgets.ts:348–566) bakes content into a
`DynamicTexture`, hides the source container, and *delegates* clicks to
interactive children by canvas hit-testing (`findButtonAt`). DOM children
cannot live inside a texture.

Options:
- **(a) Keep buttons inside scroll regions on canvas** (mixed mode) —
  character-detail action buttons, script-library rows, shop/inventory
  rows stay Phaser objects; only "chrome" buttons (header, tabs, dialogs)
  become DOM. Lowest risk, but the rows are precisely what tests most want
  to click — the strategy's automation value drops sharply.
- **(b) Lift scroll content into the DOM** — the region becomes an
  `overflow-y: auto` div (native scrolling, native wheel, simpler code —
  it could actually *delete* ~200 lines of delegation/drag logic), with
  canvas art (icons/textures) embedded as positioned children or
  `<canvas>`/`<img>` chips. Bigger rewrite of `makeScrollRegion` and every
  panel that builds rows (boxes, party, equip, inventory, apply, shop,
  recruitment, script library, combat log — 10+ panels), but the result is
  dramatically more testable and removes the texture-baking quirks
  documented in the widget header comments.
- **(c) Two-layer hybrid:** DOM overlay *above* the scroll viewport whose
  children are position-synced to `scrollOffset()` — fragile, duplicates
  layout math, drifts on every panel change. Not recommended.

**(b) is the coherent end-state; (a) is the pragmatic first step.** Budget
P3 accordingly and decide before starting.

### 4.4 Text and layout fidelity
Canvas text (letter-spacing, word-wrap widths, `truncate()`, exact pixel
positions tuned against `THEME.fonts.size`) will not be reproduced exactly
by CSS reflow. Every converted widget risks small visual shifts;
`truncate()`-based labels need `text-overflow: ellipsis` equivalents;
centering that relied on `setOrigin(0.5, 0.5)` needs flexbox.
**Mitigation:** screenshot-diff smoke tests (Playwright `toHaveScreenshot`)
for the MetaScene header/tab bar before and after conversion; keep visual
tolerance explicit. Budget visual-polish iterations into P2 — this is
where "it works but looks off" time goes.

### 4.5 Theme system must drive two renderers
`THEME` is a mutable TS object applied by rebuilding Phaser objects
(`setTheme` + `MetaScene.scheduleThemeApply()` → `scene.restart()`).
DOM widgets need the same colors without a restart:
**Mitigation:** publish `THEME` → CSS custom properties inside `setTheme()`
(the overlay precedent in §2.3), and make DOM widgets purely CSS-driven so
a variable update restyles them live. The scene restart then only rebuilds
canvas content. This is a genuine architectural improvement but must be
wired carefully or Theme Studio edits will leave DOM widgets stale.

### 4.6 Lifecycle: destroy, restart, sleep
DOM nodes must be removed when their GameObject dies (`preDestroy` in
Phaser's `DOMElement` does remove the node — good) and when scenes
restart (`MetaScene` restarts wholesale on theme change; `BattleScene`
rebuilds cards per turn — though cards stay canvas). Risks: orphaned nodes
if we manage DOM manually instead of via `DOMElement`; leaked listeners on
transient dropdown popups. **Mitigation:** always create widgets through
`this.add.dom(...)` so Phaser owns insertion/removal; never append to
`document.body` directly (the two existing overlays do — keep their
existing manual pattern, but the widget layer should not copy it).

### 4.7 Performance
Hundreds of DOM nodes over a WebGL canvas force additional composites;
CSS transitions on buttons can jank a 60fps battle scene if overused.
**Mitigation:** controls-only scope (tens of nodes, not hundreds); no
per-frame DOM writes (Phaser only touches transform on camera move —
static during normal play); avoid `box-shadow`/`filter` animations on
frequently rebuilt elements. Measure with the existing dev server + Chrome
performance panel before/after; this is unlikely to be fatal but should be
checked in the battle scene with the action panel open.

### 4.8 `Scale.FIT` and fullscreen edge cases
Handled by ScaleManager's container re-scale (§1), **but**: text inputs
and dropdown popups inside a CSS-`transform: scale()`d container behave
mostly fine in Chromium (the test target), while font rendering at
non-integer scales gets slightly blurry and `position: fixed` children
(popups) escape the scaled container. **Mitigation:** position dropdown
popups absolutely inside the widget layer (not `position: fixed`);
re-verify after the fullscreen toggle (`src/core/fullscreen.ts`) since the
page — not just the canvas — goes fullscreen.

### 4.9 Selenium parity
Native DOM is Selenium's home turf — `By.css`, `ExpectedConditions`,
real clicks all work with no injection. This is Strategy 2's strongest
automation advantage over Strategy 1 for a Selenium-based suite. No
mitigation needed; note only that Phaser's container default
`pointer-events: none` means Selenium must target the widgets themselves,
not container coordinates.

### 4.10 Scope creep / half-migrated state
The repo will spend weeks in a mixed state (some controls DOM, some
canvas). During that window, selectors differ per screen and tests must
know which layer a control lives on. **Mitigation:** migrate by *surface*
not by *widget type* — finish all of MetaScene's chrome before touching
RunScene — and record the layer in each test ID's convention or in a
coverage table in `docs/testing.md`.

---

## 5. What success looks like

1. `page.getByRole('button', { name: 'Start Run' }).click()` works with
   no coordinate math, no custom API, in both Playwright and Selenium.
2. Disabled/checked state assertable natively (`toBeDisabled()`,
   `toBeChecked()`).
3. Keyboard tab-order + Enter activation work in the real product (an
   accessibility win the game currently lacks entirely).
4. Existing script-editor E2E spec passes after selector rewrite; new
   specs cover canvas→DOM-converted chrome with standard selectors.
5. Visual regression contained: screenshot diffs of MetaScene header/tabs
   within agreed tolerance; Theme Studio edits restyle DOM widgets live.

---

## 6. Strategy 1 vs Strategy 2 — decision guidance

| If your priority is… | Choose |
| --- | --- |
| Fastest path to a working, trustworthy E2E suite | **Strategy 1** |
| Selenium-first team, minimal custom harness | **Strategy 2** (or 1 with the `?ui=1` clickable overlay) |
| Keyboard/screen-reader accessibility as a product requirement | **Strategy 2** |
| Zero risk to gameplay/visuals this sprint | **Strategy 1** |
| Long-term UI architecture cleanup (deleting scroll-delegation complexity) | **Strategy 2, phase (b)** — as a deliberate rewrite, not a test fix |
| Both, staged | **1 now → 2 later:** Strategy 1's registry/test-ID taxonomy is *the same tagging Strategy 2 needs*; nothing built in Strategy 1 is thrown away (the action API simply becomes thin wrappers over native DOM events for converted widgets). |
