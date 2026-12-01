import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveDetailsTab } from '../src/components/detail/GameDetailsWindow.jsx'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (relative) => readFileSync(resolve(root, relative), 'utf8')

test('only an allowed tab becomes the initial tab', () => {
  expect(resolveDetailsTab('?tab=Media')).toBe('Media')
  expect(resolveDetailsTab('?tab=Record')).toBe('Record')
  expect(resolveDetailsTab('?tab=bogus')).toBe('Record')
  expect(resolveDetailsTab('')).toBe('Record')
})

test('a local title gets a pen beside Previews that opens the Media tab', () => {
  const src = read('src/components/detail/GameDetailPage.jsx')
  const section = src.slice(src.indexOf('previews: ('), src.indexOf('versions: ('))
  expect(section).toMatch(/<h2[^>]*>Previews<\/h2>/)
  expect(section).toMatch(/canManageLocalTitle/)
  expect(section).toMatch(/onClick=\{\(\) => openProperties\('Media'\)\}/)
  const open = src.slice(src.indexOf('const openProperties ='), src.indexOf('const manualWebsite ='))
  expect(open).toContain('openGameProperties(game.record_id, tab)')
})

test('the Properties button opens details without forwarding the click event as a tab', () => {
  const src = read('src/components/detail/GameDetailPage.jsx')
  expect(src).toContain('onOpenProperties={() => openProperties()}')
})

test('the requested tab reaches both new and already-open details windows', () => {
  const preload = read('electron/preload.js')
  expect(preload).toMatch(/openGameProperties: \(recordId, tab\) =>[\s\S]*?ipcRenderer\.invoke\("open-game-properties", recordId, tab\)/)

  const ipc = read('electron/ipc/games.js')
  expect(ipc).toMatch(/ipcMain\.handle\('open-game-properties', async \(event, recordId, tab\) => \{\s*createGameDetailsWindow\(recordId, tab\)/)

  const main = read('electron/main.js')
  expect(main).toContain('function createGameDetailsWindow(recordId, tab)')
  expect(main).toContain("tab=${encodeURIComponent(tab)}")
  expect(main).toContain("webContents.send('game-details-select-tab', tab)")
  expect(main).toMatch(/webContents\.once\('did-finish-load', selectTab\)/)
  expect(main).toMatch(/isLoading\(\)/)
  expect(main).toContain("win.webContents.once('did-finish-load'")

  const renderer = read('src/components/detail/GameDetailsWindow.jsx')
  expect(renderer).toContain('onGameDetailsSelectTab(')
  expect(renderer).toContain('resolveDetailsTab(window.location.search)')
})
