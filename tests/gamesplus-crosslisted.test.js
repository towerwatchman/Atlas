import { test, expect } from 'vitest'

// catalog_index is built once for every user, so it cannot know who is looking.
// For a title that is on F95/Steam/GOG as well as behind a Games+ LewdCorner
// thread, the tile shows without access (see lewdcorner-tier.test.js), so the
// projection keeps the LC thread's tags, rating, dates and URL out of it.
// Otherwise the tile would show LC-only tags and could be found by them.

const { projectAtlasRow, CATALOG_INDEX_VERSION } = require('../electron/db/catalogIndex.js')
const COLUMNS = [
  'catalog_key', 'record_id', 'source', 'atlas_id', 'steam_id', 'gog_id', 'lc_id',
  'f95_id', 'local_record_id', 'is_installed', 'title', 'short_name', 'creator',
  'engine', 'category', 'status', 'censored', 'language', 'tags_text', 'tags_filter', 'search_text',
  'site_url', 'rating_best', 'likes_best',
]
const project = (row) => {
  const values = projectAtlasRow({ atlas_id: 1, title: 'T', ...row }, Date.now())
  return Object.fromEntries(COLUMNS.map((name, i) => [name, values[i]]))
}

const LC = (tier) => ({
  lc_id: 11, lc_content_tier: tier, lc_tags: 'lc-only', lc_prefixes: 'Plus',
  lc_rating: 5, lc_likes: 500, lc_site_url: 'https://lewdcorner.com/threads/11/',
  lc_thread_updated: '2026-01-01',
})
const F95 = { f95_id: 22, f95_tags: 'f95-tag', f95_rating: 3, f95_likes: 30, f95_site_url: 'https://f95zone.to/threads/22/' }

test('an F95 title with a Games+ LC thread carries no LC metadata', () => {
  const tile = project({ ...F95, ...LC('VIP') })
  expect(tile.source).toBe('f95')
  expect(tile.tags_text).not.toMatch(/lc-only|Plus/)
  expect(tile.rating_best).toBe(3)
  expect(tile.likes_best).toBe(30)
  expect(tile.site_url).toBe('https://f95zone.to/threads/22/')
  // lc_id stays: the Browse gate and a Plus user's detail page key on it.
  expect(tile.lc_id).toBe(11)
})

test('a Steam title with a Games+ (or untiered) LC thread is a Steam tile', () => {
  for (const tier of ['VIP', null]) {
    const tile = project({ steam_id: 33, ...LC(tier) })
    expect(tile.source).toBe('steam')
    expect(tile.site_url).toBeNull()
    expect(String(tile.tags_text ?? '')).not.toMatch(/lc-only/)
  }
})

test('a GOG title with a Games+ LC thread is not a LewdCorner tile', () => {
  expect(project({ gog_id: 44, ...LC('VIP') }).source).toBe('atlas')
})

test('a Free LC thread, or an LC-only title, keeps its LC metadata', () => {
  const free = project({ steam_id: 33, ...LC('Free') })
  expect(free.source).toBe('lewdcorner')
  expect(free.tags_text).toMatch(/lc-only/)
  const lcOnly = project({ ...LC('VIP') })
  expect(lcOnly.source).toBe('lewdcorner')
  expect(lcOnly.site_url).toBe('https://lewdcorner.com/threads/11/')
})

test('the projection change forces an index rebuild', () => {
  expect(CATALOG_INDEX_VERSION).toBeGreaterThanOrEqual(8)
})
