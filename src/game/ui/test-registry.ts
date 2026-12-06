/**
 * Test registry behind `window.__ui` — the automation API the Playwright
 * suite drives (Strategy 1 build plan, M0; grown in M1–M4).
 *
 * Framework-agnostic on purpose: no Phaser import, structural types only,
 * so Vitest can unit-test it in the `node` environment. A registered object
 * only needs to emit a `destroy` event when it dies.
 */

/** Anything with Phaser's GameObject `destroy` event (structural — no Phaser import). */
export interface Destroyable {
  on(event: 'destroy', fn: () => void): unknown
}

export interface Entry {
  id: string
  kind: string
  label: string
  sceneKey: string
  invoke?: () => void
  // M2 read-API: live getters so snapshot() reflects state changes at call time.
  getText?: () => string
  getDisabled?: () => boolean
  getChecked?: () => boolean
  getBounds?: () => { x: number; y: number; w: number; h: number }
  // M3 action-API handles. Read live, never serialized (they're functions).
  // setChecked drives a checkbox off-screen; selectOption drives a dropdown
  // by exact label; setText drives a DOM <input> the game owns outside Phaser.
  setChecked?: (value: boolean) => void
  selectOption?: (optionLabel: string) => boolean
  setText?: (value: string) => void
}

/** Bumps on every registry mutation; `window.__ui.generation` reads this live. */
let generationCount = 0
/** M5 mirror subscribes to this; notify() runs inside bumpGeneration(). */
const listeners = new Set<() => void>()

/** Current registry-generation counter. */
export function generation(): number {
  return generationCount
}

/** Register a change listener, called on every registry mutation (M5 mirror). */
export function onChange(cb: () => void): void {
  listeners.add(cb)
}

function bumpGeneration(): void {
  generationCount++
  for (const cb of [...listeners]) cb()
}

/** Serialized entry returned by snapshot()/get() — JSON-safe, no functions. */
export interface UiSnapshotEntry {
  id: string
  kind: 'button' | 'checkbox' | 'dropdown' | 'text' | 'hit'
  label: string
  sceneKey: string
  text?: string
  disabled?: boolean
  checked?: boolean
  visible: 'yes' | 'no' | 'clipped'
  bounds?: { x: number; y: number; w: number; h: number }
}

/**
 * The full automation API contract. M0 implements only `version`,
 * `generation`, and `click` (main.ts casts the partial literal with `as`);
 * the remaining members arrive in M2–M4.
 */
export interface UiApi {
  readonly version: 1
  readonly generation: number
  snapshot(): UiSnapshotEntry[]
  get(id: string): UiSnapshotEntry | null
  click(id: string): { ok: true } | { ok: false; reason: 'not-found' | 'disabled' }
  setChecked(id: string, value: boolean): { ok: boolean; reason?: string }
  select(id: string, optionLabel: string): { ok: boolean; reason?: string }
  setText(id: string, value: string): { ok: boolean; reason?: string }
  bounds(id: string): { x: number; y: number; w: number; h: number } | null
  cssBounds(id: string): { x: number; y: number; w: number; h: number } | null
  tooltip(): { text: string }[] | null
}

/** `Start Run` → `start-run`: lowercase, non-alphanumerics collapse to `-`. */
export function slug(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Default ID scheme: `{scene}.{kind}.{slug(label)}`. */
export function defaultId(
  scene: { sys: { settings: { key: string } } },
  kind: string,
  label: string,
): string {
  return `${scene.sys.settings.key}.${kind}.${slug(label)}`
}

const entries = new Map<string, Entry>()
// Objects registered for automation. The Playwright coverage walk compares each
// reachable node against this set (see tests/e2e/ui-coverage.spec.ts) rather than
// relying on a marker written onto a game object.
export const registeredObjs = new Set<Destroyable>()

export function register(entry: Entry, obj?: Destroyable): void {
  // Duplicate ids get a numeric suffix, so the destroy-by-id cleanup below
  // can never delete someone else's entry (the API contract promises `…#2`;
  // M1 task 6 watches for these warnings).
  let id = entry.id
  if (entries.has(id)) {
    let n = 2
    while (entries.has(`${id}#${n}`)) n++
    console.warn(`[ui-registry] duplicate id "${id}" — using "${id}#${n}"; add an explicit testId`)
    id = `${id}#${n}`
  }
  entries.set(id, { ...entry, id })
  // Phaser widgets carry a `destroy` event (structural check) so the registry
  // can drop the entry when the game object dies. DOM inputs the game creates
  // outside Phaser have neither — they're owned by the panel that builds them
  // and unregister via `unregister()` when that panel tears them down.
  if (obj && typeof (obj as unknown as { on?: unknown }).on === 'function') {
    registeredObjs.add(obj)
    obj.on('destroy', () => {
      entries.delete(id)
      registeredObjs.delete(obj)
      bumpGeneration()
    })
  }
  bumpGeneration()
}

/**
 * Remove a single entry. Called when a widget dies (Phaser path) or when the
 * panel that owns a DOM input tears it down — always bumps generation.
 */
export function unregister(id: string): void {
  if (entries.delete(id)) bumpGeneration()
}

/**
 * Invoke an id: factory-registered widgets carry an `invoke` handle; any
 * other interactive object was tagged via `tagInteractive` and its default
 * `invoke` already fakes a pointerdown (M1 default). `disabled` widgets are
 * reported back as `{ ok: false, reason: 'disabled' }` rather than run.
 */
export function click(id: string): { ok: true } | { ok: false; reason: 'not-found' | 'disabled' } {
  const e = entries.get(id)
  if (!e) return { ok: false, reason: 'not-found' }
  if (e.getDisabled?.() === true) return { ok: false, reason: 'disabled' }
  if (e.invoke) {
    e.invoke()
    return { ok: true }
  }
  return { ok: false, reason: 'not-found' }
}

/**
 * Set a checkbox's checked state. Programmatic sets never fire the panel's
 * `change` event (the panel drives state from the UI, not the API) — the
 * registry just records the value and bumps generation.
 */
export function setChecked(id: string, value: boolean): { ok: boolean; reason?: string } {
  const e = entries.get(id)
  if (!e) return { ok: false, reason: 'not-found' }
  if (!e.setChecked) return { ok: false, reason: 'not-supported' }
  e.setChecked(value)
  return { ok: true }
}

/**
 * Select a dropdown by exact option label: run that option's handler, then
 * close the panel. Returns false (not-found) when no option matches.
 */
export function select(id: string, optionLabel: string): { ok: boolean; reason?: string } {
  const e = entries.get(id)
  if (!e) return { ok: false, reason: 'not-found' }
  if (!e.selectOption) return { ok: false, reason: 'not-supported' }
  return e.selectOption(optionLabel) ? { ok: true } : { ok: false, reason: 'not-found' }
}

/**
 * Drive a DOM <input> the game creates outside Phaser (e.g. a rename prompt).
 * Sets the value, then dispatches a single `keydown`(Enter) — the one event
 * each game input listens on to submit. Dispatching change/blur too would fire
 * submit twice and the second remove() throws NotFoundError.
 */
export function setText(id: string, value: string): { ok: boolean; reason?: string } {
  const e = entries.get(id)
  if (!e) return { ok: false, reason: 'not-found' }
  if (!e.setText) return { ok: false, reason: 'not-supported' }
  e.setText(value)
  return { ok: true }
}

function serialize(e: Entry): UiSnapshotEntry {
  return {
    id: e.id,
    kind: e.kind as UiSnapshotEntry['kind'],
    label: e.label,
    sceneKey: e.sceneKey,
    text: e.getText?.(),
    disabled: e.getDisabled?.(),
    checked: e.getChecked?.(),
    // M2: nothing is scrolled out by design — always report 'yes'.
    visible: 'yes',
    bounds: e.getBounds?.(),
  }
}

/** JSON-safe view of the whole registry. Never returns the live entries. */
export function snapshot(): UiSnapshotEntry[] {
  return [...entries.values()].map(serialize)
}

/** Look up a single entry by its automation id, or `null`. */
export function get(id: string): UiSnapshotEntry | null {
  const e = entries.get(id)
  return e ? serialize(e) : null
}

/** Remove every entry registered during `sceneKey`'s lifetime. Called from
 * each scene's `SHUTDOWN` hook so a rebuild starts from an empty registry. */
export function sweepScene(sceneKey: string): void {
  for (const [id, e] of [...entries]) {
    if (e.sceneKey === sceneKey) {
      entries.delete(id)
      bumpGeneration()
    }
  }
}

/**
 * Register an ad-hoc interactive object (one of the ~26 `setInteractive`
 * sites not covered by the widget factories). Fills the hit defaults,
 * registers it, and marks it so the coverage walk can see it.
 */
export function tagInteractive(
  scene: Phaser.Scene,
  obj: Phaser.GameObjects.GameObject,
  label: string,
  opts: { testId?: string; invoke?: () => void } = {},
): Phaser.GameObjects.GameObject {
  register(
    {
      id: opts.testId ?? defaultId(scene, 'hit', label),
      kind: 'hit',
      label,
      sceneKey: scene.sys.settings.key,
      invoke: opts.invoke ?? (() => obj.emit('pointerdown', fakePointer())),
    },
    obj as Destroyable,
  )
  ;(obj as unknown as Record<string, unknown>).__uiTagged = true
  return obj
}

interface FakePointer {
  x: number
  y: number
  worldX: number
  worldY: number
  leftButton: boolean
}

function fakePointer(): FakePointer {
  return { x: 0, y: 0, worldX: 0, worldY: 0, leftButton: true }
}
