// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import MappingsTab from '../src/components/detail/window/MappingsTab.jsx'

afterEach(cleanup)

test('games+ mapping tab keeps non-LewdCorner links and lets manual values win', () => {
  render(<MappingsTab
    game={{
      title: 'Plus Test Title',
      record_id: 1,
      lewdcornerTier: 'Premium',
      lc_id: '23546',
      external_ids: JSON.stringify({ patreon: 'catalog_handle' }),
      manual_external_ids: JSON.stringify({ patreon: 'manual_handle' }),
    }}
    onAddMapping={() => {}}
  />)

  expect(screen.queryByText('catalog_handle')).toBeNull()
  expect(screen.getByText('manual_handle')).toBeTruthy()
})

test('opens a dedicated external links editor', () => {
  const onEditExternalLinks = vi.fn()
  render(<MappingsTab
    game={{ title: 'Plus Test Title', record_id: 1, lewdcornerTier: 'Premium', lc_id: '23546' }}
    onAddMapping={() => {}}
    onEditExternalLinks={onEditExternalLinks}
  />)

  fireEvent.click(screen.getByText('Edit External Links'))
  expect(onEditExternalLinks).toHaveBeenCalledTimes(1)
})

test('a manual F95 id is not duplicated in the external links table', () => {
  render(<MappingsTab
    game={{
      title: 'Mapped Title',
      record_id: 3,
      manual_external_ids: JSON.stringify({ f95_id: '12345' }),
    }}
    onAddMapping={() => {}}
    onEditExternalLinks={() => {}}
  />)

  expect(screen.getAllByText('F95Zone')).toHaveLength(1)
})

test('a Free-tier title keeps catalog links', () => {
  render(<MappingsTab
    game={{
      title: 'Free Test Title',
      record_id: 2,
      lewdcornerTier: 'Free',
      lc_id: '23546',
      external_ids: JSON.stringify({ patreon: 'catalog_handle' }),
      manual_external_ids: '{}',
    }}
    onAddMapping={() => {}}
  />)

  expect(screen.getByText('catalog_handle')).toBeTruthy()
})
