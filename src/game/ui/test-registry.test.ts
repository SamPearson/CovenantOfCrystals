/** Unit tests for the M2 read-API surface of the test registry. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  register,
  unregister,
  snapshot,
  get,
  generation,
  onChange,
  sweepScene,
  registeredObjs,
  click,
  setChecked,
  select,
  setText,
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

describe('click', () => {
  it('invokes a button and returns ok', () => {
    let clicked = false
    const id = nextId('button')
    register(
      {
        id,
        kind: 'button',
        label: 'Start',
        sceneKey: 'RunScene',
        invoke: () => {
          clicked = true
        },
      },
      mockDestroyable(),
    )
    expect(click(id)).toEqual({ ok: true })
    expect(clicked).toBe(true)
  })

  it('returns disabled for a disabled button without invoking', () => {
    let clicked = false
    const id = nextId('button')
    register(
      {
        id,
        kind: 'button',
        label: 'Start',
        sceneKey: 'RunScene',
        invoke: () => {
          clicked = true
        },
        getDisabled: () => true,
      },
      mockDestroyable(),
    )
    expect(click(id)).toEqual({ ok: false, reason: 'disabled' })
    expect(clicked).toBe(false)
  })

  it('returns not-found for an unknown id', () => {
    expect(click(nextId('missing'))).toEqual({ ok: false, reason: 'not-found' })
  })
})

describe('setChecked', () => {
  it('sets the checkbox and returns ok', () => {
    let value = false
    const id = nextId('checkbox')
    register(
      {
        id,
        kind: 'checkbox',
        label: 'Infinite',
        sceneKey: 'RunScene',
        setChecked: (v: boolean) => {
          value = v
        },
      },
      mockDestroyable(),
    )
    expect(setChecked(id, true)).toEqual({ ok: true })
    expect(value).toBe(true)
    expect(setChecked(id, false)).toEqual({ ok: true })
    expect(value).toBe(false)
  })

  it('returns not-supported when the entry has no setChecked', () => {
    const id = nextId('text')
    register({ id, kind: 'text', label: 'Text', sceneKey: 'TestScene' }, mockDestroyable())
    expect(setChecked(id, true)).toEqual({ ok: false, reason: 'not-supported' })
  })

  it('returns not-found for an unknown id', () => {
    expect(setChecked(nextId('missing'), true)).toEqual({ ok: false, reason: 'not-found' })
  })
})

describe('select', () => {
  it('selects an option and returns ok', () => {
    const chosen: string[] = []
    const id = nextId('dropdown')
    register(
      {
        id,
        kind: 'dropdown',
        label: 'Tavern',
        sceneKey: 'MetaScene',
        selectOption: (label: string) => {
          chosen.push(label)
          return true
        },
      },
      mockDestroyable(),
    )
    expect(select(id, 'Party')).toEqual({ ok: true })
    expect(chosen).toEqual(['Party'])
  })

  it('returns not-found for an option that does not exist', () => {
    expect(select(nextId('dropdown'), 'Missing')).toEqual({ ok: false, reason: 'not-found' })
  })
})

describe('setText', () => {
  it('invokes the text handler and returns ok', () => {
    let called = false
    const id = nextId('text')
    register(
      {
        id,
        kind: 'text',
        label: 'Rename',
        sceneKey: 'MetaScene',
        setText: () => {
          called = true
        },
      },
      mockDestroyable(),
    )
    expect(setText(id, 'new name')).toEqual({ ok: true })
    expect(called).toBe(true)
  })

  it('returns not-supported for a read-only text entry', () => {
    const id = nextId('text')
    register({ id, kind: 'text', label: 'Text', sceneKey: 'TestScene' }, mockDestroyable())
    expect(setText(id, 'x')).toEqual({ ok: false, reason: 'not-supported' })
  })

  it('returns not-found for an unknown id', () => {
    expect(setText(nextId('missing'), 'x')).toEqual({ ok: false, reason: 'not-found' })
  })
})

describe('DOM input register/setText/unregister', () => {
  it('registers a non-Phaser input, applies setText, and unregisters on removal', () => {
    const listeners = { change: [] as Array<() => void>, keydown: [] as Array<() => void>, blur: [] as Array<() => void> }
    const input = {
      id: 'dom-test.text.input',
      value: '',
      dispatchEvent: (event: { type: string; key?: string }) => {
        ;(listeners as unknown as Record<string, Array<() => void>>)[event.type]?.forEach((fn) => fn())
      },
      remove: () => { /* noop */ },
      addEventListener: (type: string, fn: () => void) => {
        ;(listeners as unknown as Record<string, Array<() => void>>)[type].push(fn)
      },
    }

    register(
      {
        id: 'dom-test.text.input',
        kind: 'text',
        label: 'DOM',
        sceneKey: 'TestScene',
        getText: () => input.value,
        setText: (value: string) => {
          input.value = value
          input.dispatchEvent(new Event('change', { bubbles: true }))
          input.dispatchEvent({ type: 'keydown', key: 'Enter' })
          input.dispatchEvent(new Event('blur', { bubbles: true }))
        },
      },
      undefined,
    )

    expect(get('dom-test.text.input')).toMatchObject({ id: 'dom-test.text.input', kind: 'text' })

    const changeSpy = vi.fn()
    const enterSpy = vi.fn()
    const blurSpy = vi.fn()
    input.addEventListener('change', changeSpy)
    input.addEventListener('keydown', enterSpy)
    input.addEventListener('blur', blurSpy)

    setText('dom-test.text.input', 'typed')
    expect(input.value).toBe('typed')
    expect(changeSpy).toHaveBeenCalled()
    expect(enterSpy).toHaveBeenCalled()
    expect(blurSpy).toHaveBeenCalled()

    unregister('dom-test.text.input')
    expect(get('dom-test.text.input')).toBeNull()
  })
})
