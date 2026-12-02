import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A Browse page filtered to LewdCorner used to fire every image request at
// once, and users on shared IPs were cut off by the site for it. The pacer
// keeps at most N in flight and starts them a minimum gap apart.

const { createLcRequestPacer } = require('../electron/lcRequestPacer.js')

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const make = (opts = {}) => createLcRequestPacer({ now: () => Date.now(), ...opts })

describe('lcRequestPacer', () => {
  it('starts no more than maxConcurrent at once, and the next when one ends', () => {
    const pacer = make({ maxConcurrent: 4, minStartGapMs: 0 })
    const started = []
    for (let i = 1; i <= 250; i++) pacer.acquire(i, () => started.push(i))
    expect(started).toEqual([1, 2, 3, 4])
    expect(pacer.queuedCount).toBe(246)

    pacer.release(2)
    expect(started).toEqual([1, 2, 3, 4, 5])
    expect(pacer.activeCount).toBe(4)
  })

  it('spaces starts at least minStartGapMs apart', () => {
    const pacer = make({ maxConcurrent: 10, minStartGapMs: 100 })
    const started = []
    for (let i = 1; i <= 5; i++) pacer.acquire(i, () => started.push(i))
    expect(started).toEqual([1])
    vi.advanceTimersByTime(99)
    expect(started).toEqual([1])
    vi.advanceTimersByTime(1)
    expect(started).toEqual([1, 2])
    vi.advanceTimersByTime(300)
    expect(started).toEqual([1, 2, 3, 4, 5])
  })

  it('frees a slot whose end event never arrives, so the queue cannot stall', () => {
    const pacer = make({ maxConcurrent: 1, minStartGapMs: 0, slotTimeoutMs: 30000 })
    const started = []
    pacer.acquire('a', () => started.push('a'))
    pacer.acquire('b', () => started.push('b'))
    expect(started).toEqual(['a'])
    vi.advanceTimersByTime(30000)
    expect(started).toEqual(['a', 'b'])
  })

  it('ignores ends of requests it never held, and double ends', () => {
    const pacer = make({ maxConcurrent: 1, minStartGapMs: 0 })
    const started = []
    pacer.acquire('a', () => started.push('a'))
    pacer.acquire('b', () => started.push('b'))
    pacer.release('not-ours')
    expect(started).toEqual(['a'])
    pacer.release('a')
    pacer.release('a')
    expect(started).toEqual(['a', 'b'])
    expect(pacer.activeCount).toBe(1)
  })
})
