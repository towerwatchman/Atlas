import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildGameLinks, linkableGameLinks } from '../src/components/detail/gameLinks.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const game = {
  title: 'Plus Test Title',
  lewdcornerTier: 'Premium',
  lc_id: '23546',
  steam_appid: '100',
  siteUrl: 'https://lewdcorner.com/threads/23546/',
  lewdCornerSiteUrl: 'https://lewdcorner.com/threads/23546/',
  external_ids: JSON.stringify({
    lc_id: '23546',
    website: 'https://example.com/official',
    patreon: 'patreon.example',
  }),
  manual_external_ids: JSON.stringify({
    lewdcorner_url: 'https://lewdcorner.com/threads/manual/',
  }),
}

const urls = (links) => links.map((link) => link.url).filter(Boolean)

describe('manual mapping save', () => {
  it('preserves editor links when source IDs are saved', () => {
    const src = readFileSync(resolve(root, 'src/components/detail/GameDetailsWindow.jsx'), 'utf8')
    expect(src).toContain('const current = await window.electronAPI?.getManualMappings?.(game.record_id)')
    expect(src).toContain('...existing,')
  })
})

describe('external links editor', () => {
  it('resolves a manual f95 id to its thread link', () => {
    const f95 = { ...game, manual_external_ids: JSON.stringify({ f95_id: '12345' }) }

    expect(urls(buildGameLinks(f95))).toContain('https://f95zone.to/threads/12345/')
  })

  it('keeps a manually pasted f95 thread URL intact', () => {
    const pasted = 'https://f95zone.to/threads/12345/'
    const f95 = { ...game, manual_external_ids: JSON.stringify({ f95_id: pasted }) }

    expect(urls(buildGameLinks(f95))).toContain(pasted)
  })
})

describe('displayed external links', () => {
  it('does not render a Website row from catalog data', () => {
    const links = buildGameLinks({ ...game, lewdcornerTier: 'Free', external_ids: JSON.stringify({ website: 'https://site.example' }) })

    expect(links.some((link) => link.label === 'Website')).toBe(false)
  })
})

describe('games+ external links', () => {
  it('hides all server links for a games+ title whose only source is LewdCorner', () => {
    const lcOnly = {
      ...game,
      steam_appid: undefined,
      siteUrl: 'https://lewdcorner.com/threads/23546/',
      lewdCornerSiteUrl: 'https://lewdcorner.com/threads/23546/',
      external_ids: JSON.stringify({ subscribestar: 'posts', itch: 'https://kamayaneko.itch.io/yolo', discord: 'jYfswVMUp' }),
      manual_external_ids: '{}',
    }

    expect(buildGameLinks(lcOnly)).toEqual([])
    expect(linkableGameLinks(lcOnly)).toEqual([])
  })

  it('keeps non-LewdCorner links when the title has both sources', () => {
    const mixed = {
      ...game,
      siteUrl: 'https://f95zone.to/threads/123/',
      lewdCornerSiteUrl: 'https://lewdcorner.com/threads/456/',
    }
    const links = urls(buildGameLinks(mixed))

    expect(links).toContain('https://f95zone.to/threads/123/')
    expect(links).not.toContain('https://lewdcorner.com/threads/456/')
  })

  it('hides LewdCorner links but keeps other sources and manual entries', () => {
    const links = urls(buildGameLinks(game))

    expect(links).not.toContain('https://lewdcorner.com/threads/23546/')
    expect(links).toContain('https://lewdcorner.com/threads/manual/')
    expect(links).toContain('https://patreon.example')
  })

  it('uses the same filtered set for clickable links', () => {
    const links = urls(linkableGameLinks(game))

    expect(links).not.toContain('https://lewdcorner.com/threads/23546/')
    expect(links).toContain('https://lewdcorner.com/threads/manual/')
  })

  it('shows nothing when LewdCorner is the only source and no manual link exists', () => {
    const none = {
      ...game,
      steam_appid: undefined,
      external_ids: JSON.stringify({ lc_id: '23546' }),
      manual_external_ids: '{}',
    }

    expect(buildGameLinks(none)).toEqual([])
    expect(linkableGameLinks(none)).toEqual([])
  })

  it('leaves Free-tier LewdCorner links alone', () => {
    const free = { ...game, lewdcornerTier: 'Free' }
    const links = urls(buildGameLinks(free))

    expect(links).toContain('https://lewdcorner.com/threads/23546/')
    expect(links).toContain('https://patreon.example')
    expect(links).toContain('https://store.steampowered.com/app/100')
  })
})
