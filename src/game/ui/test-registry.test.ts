import { describe, it, expect } from 'vitest'

import { boundsOf, computeVisible } from './test-registry'

describe('boundsOf', () => {
  it('prefers getBounds', () => {
    const obj = {
      getBounds: () => ({ x: 10, y: 20, width: 30, height: 40 }),
    }
    expect(boundsOf(obj)).toEqual({ x: 10, y: 20, w: 30, h: 40 })
  })

  it('falls back to the world matrix when getBounds is absent', () => {
    const obj = {
      getWorldTransformMatrix: () => ({
        getX: (x: number, _y: number) => (x === 0 && _y === 0 ? 5 : 100),
        getY: (x: number, _y: number) => (x === 0 && _y === 0 ? 6 : 200),
      }),
      width: 12,
      height: 18,
    }
    expect(boundsOf(obj)).toEqual({ x: 5, y: 6, w: 12, h: 18 })
  })

  it('returns null when neither is available', () => {
    expect(boundsOf({})).toBeNull()
    expect(boundsOf(null)).toBeNull()
    expect(boundsOf(undefined)).toBeNull()
  })
})

describe('computeVisible', () => {
  it('reports "no" when an ancestor is not visible (panel-switch case)', () => {
    const inner = { visible: true, parentContainer: { visible: false, parentContainer: { visible: true } } } as any
    expect(computeVisible(inner)).toBe('no')
  })

  it('reports "yes" when no ancestor is hidden', () => {
    const inner = { visible: true, parentContainer: { visible: true, parentContainer: { visible: true } } } as any
    expect(computeVisible(inner)).toBe('yes')
  })

  it('reports "clipped" when the content row is outside the viewport scroll window', () => {
    const getScroll = () => ({
      contentY: 300,
      viewport: { x: 0, y: 0, width: 360, height: 240 },
      scrollOffset: 0,
    })
    expect(computeVisible({ visible: true }, getScroll)).toBe('clipped')
  })

  it('reports "yes" when the content row is inside the viewport scroll window', () => {
    const getScroll = () => ({
      contentY: 100,
      viewport: { x: 0, y: 0, width: 360, height: 240 },
      scrollOffset: 0,
    })
    expect(computeVisible({ visible: true }, getScroll)).toBe('yes')
  })

  it('accounts for the scroll offset', () => {
    const getScroll = () => ({
      contentY: 420,
      viewport: { x: 0, y: 0, width: 360, height: 240 },
      scrollOffset: 180,
    })
    expect(computeVisible({ visible: true }, getScroll)).toBe('yes')
  })

  it('reports "clipped" when scrolled content rises above the viewport', () => {
    const getScroll = () => ({
      contentY: 100,
      viewport: { x: 0, y: 0, width: 360, height: 240 },
      scrollOffset: 200,
    })
    expect(computeVisible({ visible: true }, getScroll)).toBe('clipped')
  })
})
