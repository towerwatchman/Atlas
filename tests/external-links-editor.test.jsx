// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import ExternalLinksEditor from '../src/components/detail/ExternalLinksEditor.jsx'

let getManualMappings
let setManualMappings
let getGame
let onClose
let onSaved

const manualResult = { success: true, mappings: { patreon: 'patreon.example', steam_appid: '99' } }
const catalogGame = () => ({
  record_id: 7,
  title: 'Saved Game',
  external_ids: JSON.stringify({ website: 'https://catalog.example', twitter: 'server_handle' }),
})

const stubApi = () => { window.electronAPI = { getManualMappings, setManualMappings, getGame } }

beforeEach(() => {
  getManualMappings = vi.fn(async () => manualResult)
  setManualMappings = vi.fn(async () => ({ success: true }))
  getGame = vi.fn(async () => catalogGame())
  onClose = vi.fn()
  onSaved = vi.fn()
  stubApi()
})

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const renderEditor = () => render(<ExternalLinksEditor
  open
  recordId={7}
  onClose={onClose}
  onSaved={onSaved}
/>)

const openDropdown = () => fireEvent.click(screen.getByLabelText('Add external link'))
const dropdownOptions = () => Array.from(screen.getByLabelText('External link type').options).map((option) => option.textContent).filter(Boolean)
const loaded = () => screen.findByPlaceholderText('https://catalog.example')
const save = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Save Links' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ record_id: 7 })))
}

test('shows only fields with data, with server values kept as placeholders', async () => {
  renderEditor()
  await loaded()

  expect(screen.getAllByTestId('external-link-row')).toHaveLength(3)
  expect(screen.getAllByTestId('external-link-row')[0].textContent).toContain('Website')
  expect(screen.getByLabelText('Patreon value').value).toBe('patreon.example')

  const website = screen.getByLabelText('Website value')
  expect(website.value).toBe('')
  expect(website.placeholder).toBe('https://catalog.example')
  const twitter = screen.getByLabelText('Twitter / X value')
  expect(twitter.value).toBe('')
  expect(twitter.placeholder).toBe('server_handle')
  expect(screen.queryByText('https://catalog.example')).toBeNull()
  expect(screen.queryByText('server_handle')).toBeNull()

  for (const label of ['SubscribeStar', 'itch.io', 'Discord']) {
    expect(screen.queryByLabelText(`${label} value`)).toBeNull()
  }
})

test('a row with server data never offers a minus, edited or not, on any tier', async () => {
  for (const tier of [undefined, 'Premium']) {
    getManualMappings = vi.fn(async () => ({ success: true, mappings: { twitter: 'my_handle' } }))
    getGame = vi.fn(async () => ({
      ...catalogGame(),
      ...(tier ? { lewdcornerTier: tier, lc_id: '23546' } : {}),
      external_ids: JSON.stringify({ twitter: 'server_handle' }),
    }))
    stubApi()

    const { unmount } = renderEditor()
    expect(await screen.findByLabelText('Twitter / X value')).toBeTruthy()
    expect(screen.getByLabelText('Twitter / X value').value).toBe('my_handle')
    expect(screen.queryByLabelText('Remove Twitter / X')).toBeNull()
    unmount()
  }
})

test('Website shows the game site URL as its server placeholder', async () => {
  getGame = vi.fn(async () => ({
    ...catalogGame(),
    external_ids: JSON.stringify({ twitter: 'server_handle' }),
    siteUrl: 'https://catalog.example/page',
  }))
  stubApi()

  renderEditor()
  expect(await screen.findByLabelText('Website value')).toBeTruthy()
  expect(screen.getByLabelText('Website value').placeholder).toBe('https://catalog.example/page')
})

test('Website stays the first row even with no data for it', async () => {
  getManualMappings = vi.fn(async () => ({ success: true, mappings: { steam_appid: '99' } }))
  getGame = vi.fn(async () => ({ ...catalogGame(), external_ids: JSON.stringify({ twitter: 'server_handle' }) }))
  stubApi()

  renderEditor()
  expect(await screen.findByLabelText('Website value')).toBeTruthy()
  expect(screen.getAllByTestId('external-link-row')[0].textContent).toContain('Website')
  expect(screen.getByLabelText('Website value').value).toBe('')
  expect(screen.getByLabelText('Website value').placeholder).toBe('')

  openDropdown()
  expect(dropdownOptions()).not.toContain('Website')

  await save()
  expect(setManualMappings).toHaveBeenCalledWith(7, { steam_appid: '99' })
})

test('Website has no remove control even when empty', async () => {
  getGame = vi.fn(async () => ({ ...catalogGame(), external_ids: JSON.stringify({ twitter: 'server_handle' }) }))
  stubApi()
  renderEditor()
  expect(await screen.findByLabelText('Website value')).toBeTruthy()

  expect(screen.queryByLabelText('Remove Website')).toBeNull()
  expect(screen.getByLabelText('Remove Patreon')).toBeTruthy()
})

test('the add control shows a blank type selector with no pending value box', async () => {
  renderEditor()
  await loaded()

  openDropdown()
  const select = screen.getByLabelText('External link type')
  expect(select.value).toBe('')
  expect(select.options[0].textContent).toBe('')
  expect(screen.queryByLabelText('New external link value')).toBeNull()
})

test('the add control closes the dropdown when pressed again', async () => {
  renderEditor()
  await loaded()

  openDropdown()
  fireEvent.click(screen.getByLabelText('Add external link'))

  expect(screen.queryByLabelText('External link type')).toBeNull()
})

test('the add control offers only unused fixed keys and adds one blank row', async () => {
  renderEditor()
  await loaded()

  expect(screen.queryByLabelText('External link type')).toBeNull()
  expect(screen.getByLabelText('Add external link')).toBeTruthy()

  openDropdown()
  expect(dropdownOptions()).toEqual(['SubscribeStar', 'itch.io', 'Discord'])

  fireEvent.change(screen.getByLabelText('External link type'), { target: { value: 'discord' } })
  expect(screen.getByLabelText('Discord value').value).toBe('')
  expect(screen.getAllByTestId('external-link-row')).toHaveLength(4)
  expect(screen.queryByLabelText('External link type')).toBeNull()

  openDropdown()
  expect(dropdownOptions()).toEqual(['SubscribeStar', 'itch.io'])
})

test('typing then clearing a server-only row restores its server placeholder and badge', async () => {
  renderEditor()
  await loaded()

  const website = screen.getByLabelText('Website value')
  fireEvent.change(website, { target: { value: 'https://manual.example' } })
  expect(website.value).toBe('https://manual.example')
  expect(website.placeholder).toBe('')

  fireEvent.change(website, { target: { value: '' } })
  expect(website.value).toBe('')
  expect(website.placeholder).toBe('https://catalog.example')
})

test('a server itch_url alias renders without becoming a manual value', async () => {
  getGame = vi.fn(async () => ({
    record_id: 7,
    title: 'Saved Game',
    external_ids: JSON.stringify({ itch_url: 'https://kamayaneko.itch.io/yolo' }),
  }))
  stubApi()
  renderEditor()

  const itch = await screen.findByLabelText('itch.io value')
  expect(itch.value).toBe('')
  expect(itch.placeholder).toBe('https://kamayaneko.itch.io/yolo')
  await save()
  expect(setManualMappings).toHaveBeenCalledWith(7, { patreon: 'patreon.example', steam_appid: '99' })
})

test('rows backed by a server link have no minus control even when overridden', async () => {
  renderEditor()
  await loaded()

  fireEvent.change(screen.getByLabelText('Website value'), { target: { value: 'https://manual.example' } })
  fireEvent.change(screen.getByLabelText('Twitter / X value'), { target: { value: 'manual_handle' } })

  expect(screen.queryByLabelText('Remove Website')).toBeNull()
  expect(screen.queryByLabelText('Remove Twitter / X')).toBeNull()
  expect(screen.getByLabelText('Remove Patreon')).toBeTruthy()
})

test('removing a manual row clears its key on save', async () => {
  renderEditor()
  await loaded()

  fireEvent.click(screen.getByLabelText('Remove Patreon'))

  await save()
  expect(setManualMappings).toHaveBeenCalledWith(7, { steam_appid: '99' })
})

test('saving writes only manual edits and keeps source ids and server values', async () => {
  renderEditor()
  await loaded()

  fireEvent.change(screen.getByLabelText('Patreon value'), { target: { value: '' } })
  openDropdown()
  fireEvent.change(screen.getByLabelText('External link type'), { target: { value: 'discord' } })
  fireEvent.change(screen.getByLabelText('Discord value'), { target: { value: 'https://discord.gg/abc' } })

  await save()
  expect(setManualMappings).toHaveBeenCalledWith(7, {
    steam_appid: '99',
    discord: 'https://discord.gg/abc',
  })
  expect(getGame).toHaveBeenCalledWith(7)
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('saving stops when the pre-save mappings read fails', async () => {
  getManualMappings = vi.fn()
    .mockResolvedValueOnce(manualResult)
    .mockResolvedValueOnce({ success: false, error: 'Read failed' })
  stubApi()

  renderEditor()
  await loaded()
  fireEvent.click(screen.getByRole('button', { name: 'Save Links' }))

  expect(await screen.findByText('Read failed')).toBeTruthy()
  expect(setManualMappings).not.toHaveBeenCalled()
  expect(onSaved).not.toHaveBeenCalled()
})

test('saving reports a rejected write without refreshing', async () => {
  setManualMappings = vi.fn(async () => ({ success: false, error: 'Write failed' }))
  stubApi()

  renderEditor()
  await loaded()
  fireEvent.click(screen.getByRole('button', { name: 'Save Links' }))

  expect(await screen.findByText('Write failed')).toBeTruthy()
  expect(onSaved).not.toHaveBeenCalled()
  expect(onClose).not.toHaveBeenCalled()
})

test('saving reports a thrown IPC error without refreshing', async () => {
  setManualMappings = vi.fn(async () => { throw new Error('IPC down') })
  stubApi()

  renderEditor()
  await loaded()
  fireEvent.click(screen.getByRole('button', { name: 'Save Links' }))

  expect(await screen.findByText('IPC down')).toBeTruthy()
  expect(onSaved).not.toHaveBeenCalled()
  expect(onClose).not.toHaveBeenCalled()
})

test('games+ titles show no server text in the editor', async () => {
  getGame = vi.fn(async () => ({
    ...catalogGame(),
    lewdcornerTier: 'Premium',
    lc_id: '23546',
    external_ids: JSON.stringify({ website: 'https://lewdcorner.com/page', twitter: 'server_handle' }),
    siteUrl: 'https://lewdcorner.com/threads/23546/',
  }))
  stubApi()

  renderEditor()
  expect(await screen.findByLabelText('Patreon value')).toBeTruthy()

  const website = screen.getByLabelText('Website value')
  expect(website.value).toBe('')
  expect(website.placeholder).toBe('')
  const twitter = screen.getByLabelText('Twitter / X value')
  expect(twitter.value).toBe('')
  expect(twitter.placeholder).toBe('')
  expect(screen.queryByText('server_handle')).toBeNull()
  expect(screen.queryByText('https://lewdcorner.com/page')).toBeNull()
  expect(screen.queryByLabelText('Remove Website')).toBeNull()
  expect(screen.queryByLabelText('Remove Twitter / X')).toBeNull()
  expect(screen.getByLabelText('Remove Patreon')).toBeTruthy()
})

test('manual alias keys are neither shown as a row nor overwritten on save', async () => {
  getManualMappings = vi.fn(async () => ({
    success: true,
    mappings: { url: 'https://legacy.example', itch_url: 'https://legacy-itch.example', steam_appid: '99' },
  }))
  stubApi()

  renderEditor()
  await loaded()
  expect(screen.getByLabelText('Website value').value).toBe('')
  expect(screen.getByLabelText('Website value').placeholder).toBe('https://catalog.example')
  expect(screen.queryByLabelText('itch.io value')).toBeNull()

  await save()
  expect(setManualMappings).toHaveBeenCalledWith(7, {
    url: 'https://legacy.example',
    itch_url: 'https://legacy-itch.example',
    steam_appid: '99',
  })
})
