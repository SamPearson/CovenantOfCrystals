import './style.css'
import { startGame } from './game/config'
import { invoke } from './game/ui/test-registry'
import type { UiApi } from './game/ui/test-registry'

window.addEventListener('DOMContentLoaded', () => {
  // Exposed for the Playwright e2e harness (tests/e2e/*.spec.ts wait on window.game)
  // and for poking at scenes from the devtools console.
  ;(window as unknown as { game: unknown }).game = startGame('game-container')

  // Automation API for the e2e harness: `__ui.click(id)` runs the onClick
  // captured when the widget was constructed (registry: game/ui/test-registry.ts).
  // Deliberately ungated — ships active in production, same posture as window.game.
  // Only `click` exists in M0; the rest of UiApi lands in M2–M4.
  window.__ui = {
    version: 1,
    generation: 0,
    click(id: string): { ok: true } | { ok: false; reason: 'not-found' | 'disabled' } {
      return invoke(id) ? { ok: true } : { ok: false, reason: 'not-found' }
    },
  } as UiApi
})
