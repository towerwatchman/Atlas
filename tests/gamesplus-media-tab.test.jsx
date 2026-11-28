// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import MediaTab from '../src/components/detail/window/MediaTab.jsx'

beforeEach(() => {
  vi.stubGlobal('window', Object.assign(window, {
    electronAPI: {
      onCustomMediaProgress: () => () => {},
      onMediaChanged: () => () => {},
    },
  }))
})

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const LC_BANNER = 'https://lewdcorner.com/attachments/plus.jpg'
const LOCAL_BANNER = 'C:/Games/Atlas/custom-banner.png'

const renderTab = (game, bannerUrl) =>
  render(<MediaTab
    game={{ title: 'Plus Test Title', ...game }}
    bannerUrl={bannerUrl}
    bannerMediaStatus="Streaming from the web"
    validPreviewUrls={[]}
    previewMediaStatus=""
    importProgress={{ text: '', progress: 0 }}
    onDownloadBanner={() => {}}
    onSelectCustomBanner={() => {}}
    onDeleteBanner={() => {}}
    onDownloadPreviews={() => {}}
    onDeletePreviews={() => {}}
    onDeleteCustomPreviews={() => {}}
    onRefreshMetadata={() => {}}
    onSaveSortOrder={() => {}}
    onResetSortOrder={() => {}}
  />)

test('a games+ title shows the shield instead of a LewdCorner banner', () => {
  renderTab({ lewdcornerTier: 'Premium', lc_id: '23546' }, LC_BANNER)

  expect(screen.getByAltText('Banner').getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
  expect(screen.queryByText('Download Banner')).toBeNull()
})

test('a games+ title keeps a locally supplied banner', () => {
  renderTab({ lewdcornerTier: 'Premium', lc_id: '23546' }, LOCAL_BANNER)

  expect(screen.getByAltText('Banner').getAttribute('src')).toContain('custom-banner.png')
  expect(screen.getByText('Download Banner')).toBeTruthy()
})

test('a Free-tier title keeps its LewdCorner banner', () => {
  renderTab({ lewdcornerTier: 'Free', lc_id: '23546' }, LC_BANNER)

  expect(screen.getByAltText('Banner').getAttribute('src')).toBe(LC_BANNER)
})
