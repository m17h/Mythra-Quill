import { describe, expect, it } from 'vitest'
import { balloonsVisible, stackBalloons } from './CommentBalloons'

describe('comment balloon stacking', () => {
  it('aligns balloons with their anchors when there is room', () => {
    const ys = stackBalloons([{ id: 'a', anchor: 100, height: 50 }, { id: 'b', anchor: 300, height: 50 }], null)
    expect(ys.get('a')).toBe(100)
    expect(ys.get('b')).toBe(300)
  })
  it('stacks overlapping balloons downward without overlap', () => {
    const ys = stackBalloons([{ id: 'b', anchor: 110, height: 60 }, { id: 'a', anchor: 100, height: 60 }, { id: 'c', anchor: 120, height: 60 }], null, 8)
    expect(ys.get('a')).toBe(100)
    expect(ys.get('b')).toBe(168)
    expect(ys.get('c')).toBe(236)
  })
  it('keeps the active balloon at its anchor and pushes earlier ones up (not above the top)', () => {
    const ys = stackBalloons([{ id: 'a', anchor: 100, height: 60 }, { id: 'b', anchor: 110, height: 60 }, { id: 'c', anchor: 120, height: 60 }], 'b', 8, 4)
    expect(ys.get('b')).toBe(110)
    expect(ys.get('a')).toBe(42)
    expect(ys.get('c')).toBe(178)
    const top = stackBalloons([{ id: 'a', anchor: 10, height: 60 }, { id: 'b', anchor: 20, height: 60 }], 'b', 8, 4)
    expect(top.get('a')).toBe(4)
    expect(top.get('b')).toBe(72)
  })
  it('shows only in Print Layout with All Markup, when comments exist and the list pane is closed', () => {
    expect(balloonsVisible('print', 'all', 2, null, true)).toBe(true)
    expect(balloonsVisible('web', 'all', 2, null, true)).toBe(false)
    expect(balloonsVisible('print', 'simple', 2, null, true)).toBe(false)
    expect(balloonsVisible('print', 'all', 0, null, true)).toBe(false)
    expect(balloonsVisible('print', 'all', 2, 'comments', true)).toBe(false)
    expect(balloonsVisible('print', 'all', 2, 'styles', false)).toBe(false)
  })
})
