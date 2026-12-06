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

export function register(entry: Entry, obj: Destroyable): void {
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
  registeredObjs.add(obj)
  obj.on('destroy', () => {
    entries.delete(id)
    registeredObjs.delete(obj)
  })
}

export function invoke(id: string): boolean {
  const e = entries.get(id)
  if (!e?.invoke) return false
  e.invoke()
  return true
}

/** Remove every entry registered during `sceneKey`'s lifetime. Called from
 * each scene's `SHUTDOWN` hook so a rebuild starts from an empty registry. */
export function sweepScene(sceneKey: string): void {
  for (const [id, e] of entries) {
    if (e.sceneKey === sceneKey) entries.delete(id)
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
