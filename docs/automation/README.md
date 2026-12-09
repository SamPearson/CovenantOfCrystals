# Automation Tools

The game renders its entire UI to a single Phaser 4 canvas (`#game-container`).
Browser DevTools, Playwright, and Selenium see no DOM structure for the game
UI — only a `<canvas>`. To make the UI inspectable and drivable, the game keeps
a **test registry** of every interactive element (buttons, checkboxes, dropdowns,
labels, hit regions) with stable IDs and live state, and mirrors it as real DOM
nodes.

These are the tools available on the automation feature branch and how to use
them. They ship **active in production** (ungated, same posture as
`window.game`); they exist to make the canvas UI automatable from the outside.

---

## What's registered

Every interactive element the game exposes carries a stable automation ID of the
form `scene.kind.slug` (for example `MetaScene.button.automation`,
`MetaScene.text.header-gold`, `MetaScene.button.start-run`):

```
{scene}.{kind}.{slug(label)}
```

`scene` is the Phaser scene key (e.g. `MetaScene`, `BattleScene`), `kind` is a
category (`button`, `checkbox`, `dropdown`, `text`, `hit`), and `slug` lowercases
`label` and collapses non-alphanumerics to `-`. Duplicate IDs get a numeric
suffix (`MetaScene.button.new#2`) — a console warning is emitted when that
happens, so prefer an explicit `testId` over relying on it.

Registry internals live in `src/game/ui/test-registry.ts`. The public surface is
`window.__ui` (below) plus the mirror DOM (next).

---

## Tool 1 — the semantic mirror (`#game-mirror`)

A live DOM overlay of the registry. It ships **hidden** (`display:none`) and
becomes visible when `body[data-ui-mirror]` is set to `"on"`. It mounts inside
`#game-container`, so it scales with the canvas; `pointer-events: none` keeps it
from ever stealing gameplay. It is **view-only** — an inspector, not a control.

**Toggle it** (DevTools Console on any page):

```js
document.body.setAttribute('data-ui-mirror', 'on')   // show it
document.body.removeAttribute('data-ui-mirror')       // hide it
```

Each registry entry renders as a DOM node: a `<button>` for buttons/checkboxes/
dropdowns, a `<span>` for text/hit regions. The node carries the entry's live
state as data attributes:

| Attribute | Meaning |
| --- | --- |
| `data-testid` | the automation ID |
| `data-role` | the kind (`button` / `checkbox` / `dropdown` / `text` / `hit`) |
| `data-visible` | `yes` / `no` / `clipped` (clipped = off-screen in a scroll region) |
| `data-disabled` | present and `"true"` when the element is disabled |
| `data-checked` | present for checkboxes (its boolean) |
| `data-bounds` | world-space `{x,y,w,h}` rect |
| text content | the label / current text |

So you can inspect the live UI tree with the normal DevTools Elements panel, no
JS required:

```
#game-container
  #game-mirror
     <button data-testid="MetaScene.button.automation" data-role="button" data-visible="yes">Automation</button>
     <span  data-testid="MetaScene.text.header-gold" data-role="text" data-visible="yes">Gold</span>
     ...
```

The mirror updates on every registry change (scene transitions, panel switches,
store mutations), coalesced into microtask bursts.

---

## Tool 2 — `window.__ui` (the action + read API)

`window.__ui` is version `1`. It is the programmatic surface: read the whole
registry, query one element, and drive inputs. Everything returns small, JSON-
safe shapes (no functions).

```ts
interface UiApi {
  readonly version: 1
  readonly generation: number          // bumped on every registry mutation

  snapshot(): UiSnapshotEntry[]        // whole registry, JSON-safe
  get(id: string): UiSnapshotEntry | null

  click(id: string): { ok: true } | { ok: false; reason: 'not-found' | 'disabled' }
  setChecked(id: string, value: boolean): { ok: boolean; reason?: string }
  select(id: string, optionLabel: string): { ok: boolean; reason?: string }
  setText(id: string, value: string): { ok: boolean; reason?: string }

  bounds(id: string): { x; y; w; h } | null   // world-space rect
  cssBounds(id: string): { x; y; w; h } | null // viewport-space rect (canvas-scaled)
  tooltip(): { text: string }[] | null        // canvas-drawn tooltip as data
}
```

### Reading

```js
// The entire live UI tree
for (const e of window.__ui.snapshot()) console.log(e.id, e.kind, e.visible, e.text)

// One element
window.__ui.get('MetaScene.button.automation')
// { id: 'MetaScene.button.automation', kind: 'button', label: 'Automation', sceneKey: 'MetaScene', text: undefined, disabled: false, visible: 'yes', bounds: {...} }
```

### Acting

```js
// Click a button (factory / tag-registered widgets carry an invoke handle)
window.__ui.click('MetaScene.button.automation')
// { ok: true } | { ok: false, reason: 'not-found' } | { ok: false, reason: 'disabled' }

// Check a checkbox, choose a dropdown by exact label
window.__ui.select('MetaScene.dropdown.tavern', 'Party')

// Type into a rename prompt (a DOM <input> the game owns outside Phaser)
window.__ui.setText('profile-panel.text.rename', 'The Vanguard')
```

`click` runs the `onClick` captured when the widget was built; `setChecked` /
`select` / `setText` drive the specific input type (checkbox, dropdown, DOM
`<input>`). Unknown inputs return `{ ok: false, reason: 'not-supported' }`.

### Geometry & tooltips

```js
// World-space bounds (Phaser coordinates) vs viewport-space (canvas scaled to
// the browser window) — the latter for matching a pixel on screen.
window.__ui.bounds('MetaScene.button.start-run')
window.__ui.cssBounds('MetaScene.button.start-run')

// Canvas-drawn tooltips have no DOM node; read them as data:
window.__ui.tooltip()   // -> [{ text: '…' }]
```

`generation` is useful to await UI settle between actions: read it before an
action, then loop until it changes after the next.

---

## Tool 3 — `window.game`

The raw Phaser instance (`startGame('game-container')` in `src/main.ts`). Reach
it for anything the registry doesn't cover — poking at scenes directly, reading
game state off actors, or emitting events on a GameObject.

```js
window.game
window.game.scene.getScenes(true)   // active scenes
```

---

## Quick start for playtesters

1. Open the game and open DevTools (F12).
2. Toggle the mirror on and browse the Elements tree to see the full UI:
   ```js
   document.body.setAttribute('data-ui-mirror', 'on')
   ```
3. To drive something, use `window.__ui` in the Console:
   ```js
   window.__ui.click('MetaScene.button.automation')
   ```
4. To script it, wrap the registry read in a generation wait, then act:
    ```js
    async function settle() {
      const g = window.__ui.generation
      while (window.__ui.generation === g) await new Promise(r => setTimeout(r, 10))
    }
    ```

### Verified examples (these IDs exist on the feature branch)

The IDs below are confirmed present in the running game (from the Playwright
suite). They follow the same `{scene}.{kind}.{slug}` rules, so any other element
is discovered the same way.

```js
// Read a live element
window.__ui.get('MetaScene.text.header-gold')
// -> { id, kind:'text', label:'Gold', visible:'yes', text:'250 gold', bounds:{...} }

// Click a real button
window.__ui.click('MetaScene.button.automation')   // -> { ok: true }
window.__ui.click('MetaScene.button.start-run')

// Choose a dropdown option by exact label
window.__ui.select('MetaScene.dropdown.tavern', 'Party')

// Check a checkbox (auto-stop options on the run screen)
window.__ui.setChecked('RunScene.checkbox.boss-battles', true)

// Type into a rename prompt (a DOM <input> the game owns outside Phaser)
window.__ui.setText('profile-panel.text.rename', 'The Vanguard')

// Bounds & geometry
window.__ui.bounds('MetaScene.button.start-run')   // world-space rect
window.__ui.cssBounds('MetaScene.button.start-run') // viewport-space (canvas-scaled)

// Canvas-drawn tooltip (no DOM node) read as data
window.__ui.tooltip()   // -> [{ text: '…' }]
```

`party.cell.<uuid>` / `party.name.<uuid>`, `boxes.cell.<uuid>`,
`apply.row.<uuid>`, `equip.row.<uuid>` and `character.rename.<uuid>` are tagged
hit regions (their IDs appear under the `MetaScene.hit.` prefix) and `run.`
controls live on the `RunScene`; all are driven through the same API.

### E2E testing

The Playwright suite drives these exact tools (`tests/e2e/*.spec.ts`,
`tests/utils/helpers.ts`). The `ui(page)` helper (`ui.click`, `ui.setChecked`,
`ui.select`, `ui.setText`, `ui.snapshot`, `ui.generation`) is the pattern new
tests should follow — see `docs/testing.md`.

---

## Build history (reference only)

The remaining files in this folder document how the automation system was
designed and decided — useful context, not runtime docs:

| File | What it covers |
| --- | --- |
| `strategy-1-semantic-mirror.md` | The recommended design (zero-drift "snapshot + action API") |
| `strategy-1-milestones.md` | M0–M8 milestones and exit criteria |
| `strategy-1-build-plan.md` | Task-level handoff for the build |
| `strategy-2-dom-widgets.md` | Alternative (real DOM widgets) vs. the mirror, and the z-order/scroll tradeoffs |
