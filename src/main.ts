import './style.css'
import { startGame } from './game/config'
import { mountMirror } from './game/ui/test-mirror'
import {
  click,
  setChecked,
  select,
  setText,
  registeredObjs,
  snapshot,
  get as getEntry,
  generation,
} from './game/ui/test-registry'
import { currentTooltipLines } from './game/ui/tooltip'
import type { UiApi } from './game/ui/test-registry'

window.addEventListener('DOMContentLoaded', () => {
  // Exposed for the Playwright e2e harness (tests/e2e/*.spec.ts wait on window.game)
  // and for poking at scenes from the devtools console.
  ;(window as unknown as { game: unknown }).game = startGame('game-container')

  // M5: element-inspector overlay. Ships hidden (display:none in style.css);
  // DevTools toggles it visible via body[data-ui-mirror]. Mounts inside
  // #game-container so it scales with the canvas and mirrors the automation
  // registry as live DOM nodes Playwright can match without page.evaluate.
  const container = document.getElementById('game-container')
  if (container) {
    const mirror = document.createElement('div')
    mirror.id = 'game-mirror'
    mirror.setAttribute('aria-hidden', 'true')
    container.appendChild(mirror)
    mountMirror(() => mirror)
  }
  // The e2e coverage walk compares each reachable input-enabled node against
  // this set of registered objects (tests/e2e/ui-coverage.spec.ts).
  ;(window as unknown as { registeredObjs: unknown }).registeredObjs = registeredObjs

  // Automation API for the e2e harness: `__ui.click(id)` runs the onClick
  // captured when the widget was constructed (registry: game/ui/test-registry.ts).
  // Deliberately ungated — ships active in production, same posture as window.game.
  // M0 exposes only `click`; `snapshot`/`get`/`generation` land in M2. `click`
  // returns {ok:false,reason:'disabled'} for factory widgets with a disabled
  // getter; `setChecked`/`select`/`setText` drive checkboxes, dropdowns, and
  // the game's own DOM inputs (M3).
  window.__ui = {
    version: 1,
    get generation() {
      return generation()
    },
    click,
    setChecked,
    select,
    setText,
    snapshot: snapshot,
    get(id: string) {
      return getEntry(id)
    },
    // M2: geometry helpers (world bounds). M3: cssBounds (viewport coords).
    bounds: (id) => getEntry(id)?.bounds ?? null,
    cssBounds: (id) => {
      const b = (window as any).__ui.bounds?.(id)
      if (!b) return null
      const game = (window as any).game
      const r = game.canvas.getBoundingClientRect()
      const sx = r.width / 960
      const sy = r.height / 540
      return { x: r.left + b.x * sx, y: r.top + b.y * sy, w: b.w * sx, h: b.h * sy }
    },
    // M4: expose the canvas-drawn tooltip as data (tooltips aren't DOM nodes).
    tooltip: () => currentTooltipLines(),
  } as UiApi
})
