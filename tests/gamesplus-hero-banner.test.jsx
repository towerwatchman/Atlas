// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import HeroBanner from '../src/components/detail/page/HeroBanner.jsx'

afterEach(cleanup)

const LC_BANNER = 'https://lewdcorner.com/attachments/plus.jpg'
const F95_BANNER = 'https://f95zone.to/banners/live.jpg'

const renderHero = (game) =>
  render(<HeroBanner
    game={{ title: 'Plus Test Title', ...game }}
    bannerRef={{ current: null }}
    bannerDimsRef={{ current: null }}
    bannerMask={{ image: 'none' }}
    onLoad={() => {}}
  />)

const heroSrc = () => screen.getByAltText('Plus Test Title hero image').getAttribute('src')

test('a games+ detail page replaces a LewdCorner hero with the bundled shield', () => {
  renderHero({ lewdcornerTier: 'Premium', lc_id: '23546', banner_url: LC_BANNER, hero_candidates: [LC_BANNER] })

  expect(heroSrc()).toMatch(/^data:image\/svg\+xml/)
})

test('a games+ detail page keeps a hero from another source', () => {
  renderHero({
    lewdcornerTier: 'Premium',
    lc_id: '23546',
    banner_url: LC_BANNER,
    hero_candidates: [F95_BANNER, LC_BANNER],
  })

  expect(heroSrc()).toBe(F95_BANNER)
})

test('a Free-tier LewdCorner detail page keeps its hero', () => {
  renderHero({ lewdcornerTier: 'Free', lc_id: '23546', banner_url: LC_BANNER, hero_candidates: [LC_BANNER] })

  expect(heroSrc()).toBe(LC_BANNER)
})
