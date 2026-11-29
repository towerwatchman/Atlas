import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isGamesPlusGame, isLcPreviewUrl } from '../src/utils/gamesPlus.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (relative) => readFileSync(resolve(root, relative), 'utf8')

describe('games+ renderer helper', () => {
  it('treats Premium, other non-Free tiers and a missing tier on a linked title as games+', () => {
    expect(isGamesPlusGame({ lewdcornerTier: 'Premium', lc_id: '23546' })).toBe(true)
    expect(isGamesPlusGame({ lewdcornerTier: 'VIP', lc_id: '23546' })).toBe(true)
    expect(isGamesPlusGame({ lc_id: '23546' })).toBe(true)
    expect(isGamesPlusGame({ lewdcornerTier: 'Free', lc_id: '23546' })).toBe(false)
    expect(isGamesPlusGame({ lewdcornerTier: 'Free' })).toBe(false)
  })

  it('matches LewdCorner hosts anywhere in the URL', () => {
    expect(isLcPreviewUrl('https://lewdcorner.com/attachments/a.png')).toBe(true)
    expect(isLcPreviewUrl('C:/Games/Atlas/banner_lewdcorner_1.webp')).toBe(true)
    expect(isLcPreviewUrl('https://f95zone.to/a.png')).toBe(false)
    expect(isLcPreviewUrl('C:/Games/Atlas/my-art.png')).toBe(false)
  })
})

describe('detail page website button', () => {
  it('hides the update-page button for games+ titles', () => {
    const src = read('src/components/detail/GameDetailPage.jsx')
    expect(src).toContain('const openWebsite = async () => {')
    expect(src).toContain('const manualWebsite = parseExternalIds(game.manual_external_ids).website')
    expect(src).toContain('const websiteUrl = manualWebsite || game.siteUrl')
    expect(src).toContain('{websiteUrl && !hideWebsite && (')
  })
})

describe('detail page games+ install action', () => {
  it('routes LC-only games+ titles to manual install', () => {
    const src = read('src/components/detail/GameDetailPage.jsx')
    expect(src).toContain('const manualInstallOnly = gamesPlus && !hasNonLcSource(game)')
    expect(src).toContain('manualInstallOnly={manualInstallOnly}')
  })
})

describe('detail page games+ media', () => {
  it('filters locally stored previews as well as the catalog fallback', () => {
    const src = read('src/components/detail/GameDetailPage.jsx')
    expect(src).toContain("const urls = await window.electronAPI.getPreviews(game.record_id)")
    expect(src).toContain("urls.filter((url) => !isGamesPlusGame(game) || !isLcPreviewUrl(url))")
  })

  it('does not offer the links editor on catalog rows', () => {
    const src = read('src/components/detail/GameDetailPage.jsx')
    expect(src).toContain('game.isCatalogEntry === true ? undefined : () => setExternalLinksModalOpen(true)')
  })
})

describe('detail page fallback', () => {
  it('filters the catalog snapshot so gated LewdCorner URLs cannot return', () => {
    const src = read('src/components/detail/GameDetailPage.jsx')
    expect(src).toContain("import { hasNonLcSource, isGamesPlusGame, isLcPreviewUrl } from '../../utils/gamesPlus.js'")
    expect(src).toContain('.filter((url) => !isGamesPlusGame(game) || !isLcPreviewUrl(url))')
  })
})
