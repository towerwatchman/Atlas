// ── Games+ catalog guard config ───────────────────────────────────────────────
//
// The guard reads a runtime snapshot so the main process can pick up a setting
// change without a restart. Unset stays false: DB-only tests and early startup
// must keep the filtering they had before this flag existed.

import { test, expect, describe, vi } from 'vitest'

const loadGuard = async () => {
  vi.resetModules()
  const mod = await import('../electron/config/runtimeConfig.js')
  return mod.default ?? mod
}

describe('games+ catalog guard config', () => {
  test('is false before any config is seeded', async () => {
    const guard = await loadGuard()
    expect(guard.getGamesPlusCatalogGuard()).toBe(false)
  })

  test('is false when explicitly disabled', async () => {
    const guard = await loadGuard()
    guard.setRuntimeConfig({ Catalog: { blockGamesPlusFromCatalog: false } })
    expect(guard.getGamesPlusCatalogGuard()).toBe(false)
  })

  test('is true when explicitly enabled', async () => {
    const guard = await loadGuard()
    guard.setRuntimeConfig({ Catalog: { blockGamesPlusFromCatalog: true } })
    expect(guard.getGamesPlusCatalogGuard()).toBe(true)
  })

  test('is true when the seeded config has no Catalog section', async () => {
    const guard = await loadGuard()
    guard.setRuntimeConfig({})
    expect(guard.getGamesPlusCatalogGuard()).toBe(true)
  })

  test('defaults to true in the config schema', () => {
    const { buildDefaultConfig } = require('../electron/config/configSchema.js')
    expect(buildDefaultConfig().Catalog.blockGamesPlusFromCatalog).toBe(true)
  })

  test('every config write refreshes the runtime snapshot', () => {
    const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'electron', 'main.js'), 'utf8')
    const setter = source.slice(source.indexOf("Object.defineProperty(ctx, 'appConfig'"), source.indexOf("Object.defineProperty(ctx, 'getConfig'"))
    expect(setter).toContain('setRuntimeConfig(v)')
  })
})
