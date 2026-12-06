/** Unit tests for the M2 read-API surface of the test registry. */
import { afterEach, describe, expect, it } from 'vitest'
import {
  register,
  snapshot,
  get,
  generation,
  onChange,
  sweepScene,
  registeredObjs,
  type Destroyable,
} from './test-registry'

afterEach(() => {
  // Tear down every registered object so snapshot()/get() are deterministic
  // across tests in this file (module state persists within one file run).
  registeredObjs.forEach((o) => (o as unknown as { destroy(): void }).destroy())
})

function mockDestroyable(): Destroyable {
  let destroyFn: (() => void) | null = null
  return {
    on: (event: 'destroy', fn: () => void) => {
      if (event === 'destroy') destroyFn = fn
    },
    destroy() {
      destroyFn?.()
    },
  } as Destroyable
}

let counter = 0
const nextId = (kind: string) => `__test__.${kind}.${counter++}`

describe('snapshot', () => {
  it('produces JSON-safe entries without functions or live objects', () => {
    const entry = {
      id: nextId('button'),
      kind: 'button',
      label: 'Start Run',
      sceneKey: 'MetaScene',
      invoke: () => {},
      getText: () => 'Start Run',
      getDisabled: () => false,
    }
    register(entry, mockDestroyable())

    const snap = snapshot()
    expect(snap[snap.length - 1]).toEqual({
      id: snap[snap.length - 1].id,
      kind: 'button',
      label: 'Start Run',
      sceneKey: 'MetaScene',
      text: 'Start Run',
      disabled: false,
      checked: undefined,
      visible: 'yes',
      bounds: undefined,
    })
  })

  it('includes optional getters and bounds when present', () => {
    let gold = '0 gold'
    register(
      {
        id: nextId('text'),
        kind: 'text',
        label: '',
        sceneKey: 'RunScene',
        getText: () => gold,
        getBounds: () => ({ x: 1, y: 2, w: 3, h: 4 }),
      },
      mockDestroyable(),
    )

    const snap = snapshot()
    const last = snap[snap.length - 1]!
    expect(last).toMatchObject({ text: '0 gold', bounds: { x: 1, y: 2, w: 3, h: 4 } })
    expect(last.kind).toBe('text')
  })

  it('tracks live getter values at call time, not registration time', () => {
    let gold = '0 gold'
    const id = nextId('text')
    register(
      { id, kind: 'text', label: '', sceneKey: 'RunScene', getText: () => gold },
      mockDestroyable(),
    )

    expect(get(id)?.text).toBe('0 gold')
    gold = '50 gold'
    expect(get(id)?.text).toBe('50 gold')
    expect(snapshot()[snapshot().length - 1]?.text).toBe('50 gold')
  })

  it('never returns the live entry object itself', () => {
    const live = mockDestroyable()
    register(
      { id: nextId('text'), kind: 'text', label: '', sceneKey: 'RunScene' },
      live,
    )
    const snap = snapshot()
    const last = snap[snap.length - 1]!
    expect(typeof last).not.toBe('function')
    expect((last as unknown as Record<string, unknown>).on).toBeUndefined()
  })
})

describe('get', () => {
  it('returns the serialized entry for a known id', () => {
    const id = nextId('text')
    register({ id, kind: 'text', label: '', sceneKey: 'MetaScene' }, mockDestroyable())
    const g = get(id)
    expect(g).not.toBeNull()
    expect(g?.id).toBe(id)
  })

  it('returns null for an unknown id', () => {
    expect(get(nextId('missing'))).toBeNull()
  })
})

describe('generation', () => {
  it('bumps on register and via onChange', () => {
    const before = generation()
    register({ id: nextId('text'), kind: 'text', label: '', sceneKey: '__test__' }, mockDestroyable())
    expect(generation()).toBe(before + 1)

    const changes: number[] = []
    onChange(() => changes.push(generation()))
    const withListener = generation()
    register({ id: nextId('text'), kind: 'text', label: '', sceneKey: '__test__' }, mockDestroyable())
    expect(generation()).toBe(withListener + 1)
    expect(changes[changes.length - 1]).toBe(withListener + 1)
  })

  it('bumps on destroy and on sweep', () => {
    const before = generation()
    const obj = mockDestroyable()
    register({ id: nextId('text'), kind: 'text', label: '', sceneKey: '__test__' }, obj)
    expect(generation()).toBe(before + 1)
    ;(obj as unknown as { destroy(): void }).destroy()
    const afterDestroy = generation()
    expect(afterDestroy).toBe(before + 2)

    // A second entry survives to sweep (the first was already destroyed).
    register({ id: nextId('text'), kind: 'text', label: '', sceneKey: '__test__' }, mockDestroyable())
    const beforeSweep = generation()
    sweepScene('__test__')
    expect(generation()).toBe(beforeSweep + 1)
    expect(snapshot()).toHaveLength(0)
  })
})
