'use strict'

let runtimeConfig = null

function setRuntimeConfig(config) {
  runtimeConfig = config
}

function getRuntimeConfig() {
  return runtimeConfig
}

// Unset stays off so DB-only tests and early startup keep their existing
// filtering; only a loaded config can turn the guard on.
function getGamesPlusCatalogGuard() {
  if (runtimeConfig === null) return false
  return getRuntimeConfig()?.Catalog?.blockGamesPlusFromCatalog !== false
}

module.exports = { setRuntimeConfig, getRuntimeConfig, getGamesPlusCatalogGuard }
