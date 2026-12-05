import { describe, it, expect, vi, afterEach } from 'vitest'
import { register, invoke, defaultId, slug } from './test-registry'

afterEach(() => vi.restoreAllMocks())

/** Minimal Destroyable mock: records the destroy listener, fires it on demand. */
function mockObj(): { obj: { on: (event: 'destroy', fn: () => void) => void }; destroy: () => void } {
  const listeners: Array<() => void> = []
  return {
    obj: {
      on: (_event, fn) => {
        listeners.push(fn)
      },
    },
    destroy: () => listeners.forEach((fn) => fn()),
  }
}

describe('slug', () => {
  it('lowercases and collapses non-alphanumerics to single hyphens', () => {
    expect(slug('Start Run')).toBe('start-run')
    expect(slug('Town: Xandor')).toBe('town-xandor')
    expect(slug('View Combat Log')).toBe('view-combat-log')
  })

  it('strips leading/trailing separators', () => {
    expect(slug(' Close! ')).toBe('close')
    expect(slug('›')).toBe('') // ambiguous labels need explicit IDs — see plan §Test ID scheme
  })
})

describe('defaultId', () => {
  it('builds {scene}.{kind}.{slug(label)}', () => {
    const scene = { sys: { settings: { key: 'MetaScene' } } }
    expect(defaultId(scene, 'button', 'Start Run')).toBe('MetaScene.button.start-run')
  })
})

describe('register / invoke', () => {
  it('invokes the stored action and reports unknown ids', () => {
    const action = vi.fn()
    const a = mockObj()
    register({ id: 'unit.test.button', kind: 'button', label: 'Go', sceneKey: 'S', invoke: action }, a.obj)

    expect(invoke('unit.test.button')).toBe(true)
    expect(action).toHaveBeenCalledTimes(1)
    expect(invoke('unit.test.does-not-exist')).toBe(false)
    a.destroy()
  })

  it('returns false for entries without an invoke (e.g. text)', () => {
    const a = mockObj()
    register({ id: 'unit.test.text', kind: 'text', label: 'Gold', sceneKey: 'S' }, a.obj)
    expect(invoke('unit.test.text')).toBe(false)
    a.destroy()
  })

  it('suffixes duplicate ids and keeps both registrations alive', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const first = vi.fn()
    const second = vi.fn()
    const a = mockObj()
    const b = mockObj()

    register({ id: 'unit.test.dup', kind: 'button', label: 'X', sceneKey: 'S', invoke: first }, a.obj)
    register({ id: 'unit.test.dup', kind: 'button', label: 'X', sceneKey: 'S', invoke: second }, b.obj)

    expect(warn).toHaveBeenCalledTimes(1)
    // The second registration now lives at the suffixed id…
    expect(invoke('unit.test.dup')).toBe(true) // first one, still at the original id
    expect(first).toHaveBeenCalledTimes(1)

    // …and destroying the FIRST registration must not delete it (the
    // pre-M0 overwrite bug would have clobbered the new entry here).
    a.destroy()
    expect(invoke('unit.test.dup')).toBe(false)
    expect(invoke('unit.test.dup#2')).toBe(true)
    expect(second).toHaveBeenCalledTimes(1)

    b.destroy()
    expect(invoke('unit.test.dup#2')).toBe(false)
  })
})
