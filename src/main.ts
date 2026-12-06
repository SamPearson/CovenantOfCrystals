import './style.css'
import { startGame } from './game/config'
import {
  invoke,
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
  // M0 exposes only `click`; `snapshot`/`get`/`generation` land in M2.
  window.__ui = {
    version: 1,
    get generation() {
      return generation()
    },
    click(id: string): { ok: true } | { ok: false; reason: 'not-found' | 'disabled' } {
      return invoke(id) ? { ok: true } : { ok: false, reason: 'not-found' }
    },
    snapshot: snapshot,
    get(id: string) {
      return getEntry(id)
    },
  } as UiApi
})
