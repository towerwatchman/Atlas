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

// Chromium's webRequest hooks run before its HTTP cache, so paced cache hits
// crawl in like fresh downloads. The memo remembers which URLs come back from
// (or may be kept in) the cache, so a repeat of one skips the queue.
describe('lcCacheMemo', () => {
  const { createLcCacheMemo } = require('../electron/lcRequestPacer.js')
  const IMG = 'https://lewdcorner.com/data/attachments/722/722808-x.jpg?hash=a'
  const done = (over = {}) => ({ url: IMG, statusCode: 200, fromCache: false, responseHeaders: {}, ...over })

  it('remembers a URL served from cache', () => {
    const memo = createLcCacheMemo()
    expect(memo.has(IMG)).toBe(false)
    memo.record(IMG, done({ fromCache: true }))
    expect(memo.has(IMG)).toBe(true)
  })

  it('remembers a network response Chromium may cache, whatever the header case', () => {
    const memo = createLcCacheMemo()
    memo.record(IMG, done({ responseHeaders: { 'Cache-Control': ['public, max-age=2592000'] } }))
    expect(memo.has(IMG)).toBe(true)
    const viaDate = createLcCacheMemo()
    viaDate.record(IMG, done({ responseHeaders: { 'last-modified': ['Tue, 01 Dec 2026 00:00:00 GMT'] } }))
    expect(viaDate.has(IMG)).toBe(true)
  })

  it('does not remember responses that must go back to the server', () => {
    for (const cc of ['no-store', 'no-cache', 'private, max-age=0']) {
      const memo = createLcCacheMemo()
      memo.record(IMG, done({ responseHeaders: { 'cache-control': [cc], 'last-modified': ['x'] } }))
      expect(memo.has(IMG)).toBe(false)
    }
    const notOk = createLcCacheMemo()
    notOk.record(IMG, done({ statusCode: 403, responseHeaders: { 'cache-control': ['max-age=60'] } }))
    expect(notOk.has(IMG)).toBe(false)
  })

  it('forgets a URL that went to the network uncacheably after all', () => {
    const memo = createLcCacheMemo()
    memo.record(IMG, done({ fromCache: true }))
    memo.record(IMG, done({ responseHeaders: { 'cache-control': ['no-cache'] } }))
    expect(memo.has(IMG)).toBe(false)
  })

  it('trusts a redirected request only when it came from cache', () => {
    const memo = createLcCacheMemo()
    const hop = 'https://lewdcorner.com/data/lc/real.jpg'
    memo.record(IMG, done({ url: hop, responseHeaders: { 'cache-control': ['max-age=60'] } }))
    expect(memo.has(IMG)).toBe(false)
    memo.record(IMG, done({ url: hop, fromCache: true }))
    expect(memo.has(IMG)).toBe(true)
  })

  it('stays bounded', () => {
    const memo = createLcCacheMemo({ max: 3 })
    for (let i = 0; i < 10; i++) memo.record(`${IMG}${i}`, done({ url: `${IMG}${i}`, fromCache: true }))
    expect(memo.size).toBeLessThanOrEqual(3)
  })
})
