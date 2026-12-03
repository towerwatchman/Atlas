// @vitest-environment jsdom
import { test, expect, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react'

import Accounts from '../src/components/settings/Accounts.jsx'

// The LewdCorner API key panel under the LewdCorner card: a link to the key
// page and a field while no key is saved, a Clear button once one is, and the
// Games+ switch for a key-only setup (no forum login).

const KEYS_PAGE = 'https://lewdcorner.com/latest-updates/api-keys'
let api
let status

const renderSettled = async () => {
  await act(async () => { render(<Accounts />) })
}

beforeEach(() => {
  cleanup()
  status = { hasKey: false, keysPage: KEYS_PAGE }
  api = {
    listAccounts: async () => [],
    getLcUserTier: vi.fn(async () => ({ tier: null })),
    steamStatus: async () => ({ connected: false }),
    getConfig: async () => ({}),
    saveSettings: async () => {},
    openExternalUrl: vi.fn(async () => {}),
    lcApiKeyStatus: vi.fn(async () => status),
    lcApiKeySet: vi.fn(async () => {
      status = { hasKey: true, keysPage: KEYS_PAGE, username: 'u', rank: 'Lewd Member', canViewPlus: true }
      return { ok: true }
    }),
    lcApiKeyClear: vi.fn(async () => {
      status = { hasKey: false, keysPage: KEYS_PAGE }
      return { ok: true }
    }),
  }
  vi.stubGlobal('window', Object.assign(globalThis.window, { electronAPI: api }))
})

test('with no key saved, "Get an API key" opens the LewdCorner key page', async () => {
  await renderSettled()
  await act(async () => { fireEvent.click(screen.getByText(/get an api key/i)) })
  expect(api.openExternalUrl).toHaveBeenCalledWith(KEYS_PAGE)
  expect(screen.queryByText(/clear key/i)).toBeNull()
})

test('saving a key sends it once, then shows the account and a Clear button', async () => {
  await renderSettled()
  fireEvent.change(screen.getByLabelText('LewdCorner API key'), { target: { value: ' lu6.10.abc0123456789abcdef ' } })
  await act(async () => { fireEvent.click(screen.getByText('Save key')) })
  expect(api.lcApiKeySet).toHaveBeenCalledWith({ apiKey: 'lu6.10.abc0123456789abcdef' })
  expect(screen.getByText(/Lewd Member/)).toBeDefined()
  expect(screen.getByText(/clear key/i)).toBeDefined()
})

test('a key LewdCorner rejects shows the reason and leaves the form up', async () => {
  api.lcApiKeySet.mockResolvedValue({ ok: false, error: 'LewdCorner rejected this API key.' })
  await renderSettled()
  fireEvent.change(screen.getByLabelText('LewdCorner API key'), { target: { value: 'lu6.10.abc0123456789abcdef' } })
  await act(async () => { fireEvent.click(screen.getByText('Save key')) })
  expect(screen.getByText('LewdCorner rejected this API key.')).toBeDefined()
  expect(screen.getByText(/get an api key/i)).toBeDefined()
})

test('Clear key removes the key and brings the form back', async () => {
  status = { hasKey: true, keysPage: KEYS_PAGE, username: 'u', rank: 'Lewd Member', canViewPlus: true }
  await renderSettled()
  await act(async () => { fireEvent.click(screen.getByText(/clear key/i)) })
  expect(api.lcApiKeyClear).toHaveBeenCalled()
  expect(screen.getByText(/get an api key/i)).toBeDefined()
})

test('both states say images and download links still need the login', async () => {
  const note = /images and\s+download links still need the LewdCorner login/i
  await renderSettled()
  expect(screen.getByText(note)).toBeDefined()
  cleanup()
  status = { hasKey: true, keysPage: KEYS_PAGE, username: 'u', rank: 'Lewd Member', canViewPlus: true }
  await renderSettled()
  expect(screen.getByText(note)).toBeDefined()
})

test('a key alone, with no forum login, shows the Games+ switch', async () => {
  status = { hasKey: true, keysPage: KEYS_PAGE, username: 'u', rank: 'Lewd Member', canViewPlus: true }
  api.getLcUserTier.mockResolvedValue({ tier: 'VIP' })
  api.getConfig = async () => ({ LewdCorner: { showGamesPlus: true } })
  await renderSettled()
  const box = screen.getByLabelText(/show games\+ content/i)
  expect(box.disabled).toBe(false)
  expect(box.checked).toBe(true)
})
