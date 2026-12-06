import './style.css'
import { startGame } from './game/config'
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
import type { UiApi } from './game/ui/test-registry'

window.addEventListener('DOMContentLoaded', () => {
  // Exposed for the Playwright e2e harness (tests/e2e/*.spec.ts wait on window.game)
  // and for poking at scenes from the devtools console.
  ;(window as unknown as { game: unknown }).game = startGame('game-container')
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
  } as UiApi
})
