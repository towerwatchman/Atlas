// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

import GameBanner from '../src/components/library/GameBanner.jsx'

afterEach(cleanup)

const REMOTE_BANNER = 'https://lewdcorner.com/banners/plus-title.jpg'
const LOCAL_BANNER = 'C:/Games/Atlas/my-art.png'

const renderBanner = (game) =>
  render(<GameBanner game={{ title: 'Plus Test Title', ...game }} onSelect={() => {}} />)

const bannerSrc = () => screen.getByAltText('Plus Test Title').getAttribute('src')

test('Premium title replaces a remote LewdCorner banner with the bundled shield', () => {
  const { container } = renderBanner({ lewdcornerTier: 'Premium', lc_id: '123', banner_url: REMOTE_BANNER })
  const src = bannerSrc()

  expect(src).toMatch(/^data:image\/svg\+xml/)
  expect(decodeURIComponent(src)).toContain('<svg')
  expect(container.innerHTML).not.toContain('lewdcorner.com')
})

test('a games+ title keeps art from another source', () => {
  const f95Banner = 'https://f95zone.to/banners/live.jpg'
  renderBanner({
    lewdcornerTier: 'Premium',
    lc_id: '123',
    banner_url: f95Banner,
    banner_candidates: [f95Banner, REMOTE_BANNER],
  })

  expect(bannerSrc()).toBe(f95Banner)
})

test('a cached LewdCorner banner is dropped for a games+ title', () => {
  renderBanner({
    lewdcornerTier: 'Premium',
    lc_id: '123',
    banner_url: REMOTE_BANNER,
    banner_candidates: ['C:/Games/Atlas/banner_lewdcorner_123.webp'],
  })

  expect(bannerSrc()).toMatch(/^data:image\/svg\+xml/)
})

test('linked title with no tier also uses the shield', () => {
  renderBanner({ lc_id: '123', banner_url: REMOTE_BANNER })

  expect(bannerSrc()).toMatch(/^data:image\/svg\+xml/)
})

test('a user-supplied local banner still wins over the shield', () => {
  renderBanner({
    lewdcornerTier: 'VIP',
    lc_id: '123',
    banner_url: REMOTE_BANNER,
    banner_candidates: [LOCAL_BANNER, REMOTE_BANNER],
  })
  const src = bannerSrc()

  expect(src).toContain('my-art.png')
  expect(src).not.toMatch(/^data:image\/svg\+xml/)
  expect(src).not.toContain('lewdcorner.com')
})

test('a Free-tier LC title keeps its remote banner', () => {
  renderBanner({ lewdcornerTier: 'Free', lc_id: '123', banner_url: REMOTE_BANNER })

  expect(bannerSrc()).toBe(REMOTE_BANNER)
})
