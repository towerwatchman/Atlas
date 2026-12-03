'use strict'

// Paces lewdcorner.com requests from the app windows (see the games+ media
// gate in main.js, which owns the webRequest hooks and calls into this).
//
// LewdCorner art is served from lewdcorner.com itself, behind Cloudflare, and
// over HTTP/2 Chromium puts no cap on parallel requests to one host: a Browse
// page filtered to LC fired up to 250 image requests at the same instant.
// Users on shared IPs (Starlink, carrier NAT) were cut off by the site for it.
// Atlas only talks to LewdCorner for login, the tier check and these images
// (the metadata comes from AtlasDB), so the images are the only bulk traffic,
// and pacing them costs a slower fill-in, nothing more.
//
// Kept free of electron so the queueing can be tested with fake timers.

function createLcRequestPacer({
  maxConcurrent = 4,
  minStartGapMs = 100,
  slotTimeoutMs = 30 * 1000,
  now = () => Date.now(),
} = {}) {
  const active = new Map() // request id -> safety timer
  const queue = []
  let lastStartAt = -Infinity
  let pumpTimer = null

  // Called from the request's completion or error event, for any request id;
  // ids that never held a slot are ignored.
  function release(id) {
    const timer = active.get(id)
    if (!timer) return
    clearTimeout(timer)
    active.delete(id)
    pump()
  }

  // Starts queued requests while slots are free, no closer together than
  // minStartGapMs. The safety timer frees a slot whose end event never comes
  // (a request Chromium drops without reporting), so the queue cannot stall
  // for the rest of the session.
  function pump() {
    if (pumpTimer) return
    while (queue.length && active.size < maxConcurrent) {
      const wait = lastStartAt + minStartGapMs - now()
      if (wait > 0) {
        pumpTimer = setTimeout(() => { pumpTimer = null; pump() }, wait)
        return
      }
      const next = queue.shift()
      lastStartAt = now()
      active.set(next.id, setTimeout(() => release(next.id), slotTimeoutMs))
      next.start()
    }
  }

  // Queue a request; `start` is called once it may go to the network.
  const acquire = (id, start) => {
    queue.push({ id, start })
    pump()
  }

  return {
    acquire,
    release,
    get activeCount() { return active.size },
    get queuedCount() { return queue.length },
  }
}

// The webRequest hooks the pacer hangs off run BEFORE Chromium's HTTP cache,
// so without this every cached image waited its turn too and a Browse page
// already seen crawled back in like a fresh download. The memo remembers, per
// requested URL, whether its last load came from the cache or may be kept
// there, and the gate lets a remembered URL skip the queue. It corrects
// itself: a remembered URL that turns out to go back to the network
// uncacheably is forgotten and paced from then on.
//
// A redirected request (attachment URL -> data/ file) is remembered only when
// it came from cache: the redirect hop itself may not be cacheable even when
// the file it lands on is.
function createLcCacheMemo({ max = 5000 } = {}) {
  const urls = new Set()

  const header = (headers, name) => {
    for (const [key, value] of Object.entries(headers || {})) {
      if (key.toLowerCase() === name) return [].concat(value).join(', ').toLowerCase()
    }
    return ''
  }

  // Fresh-without-asking per Chromium: an explicit lifetime, or a
  // Last-Modified it may use for heuristic freshness. ETag alone means a
  // conditional request every time, which is network traffic worth pacing.
  const mayServeFromCache = (headers) => {
    const cacheControl = header(headers, 'cache-control')
    if (/no-store|no-cache|max-age=0\b/.test(cacheControl)) return false
    if (/max-age=\d+/.test(cacheControl)) return true
    return Boolean(header(headers, 'expires') || header(headers, 'last-modified'))
  }

  // `details` is webRequest's onCompleted payload for the request that was
  // made for `requestedUrl`.
  function record(requestedUrl, details) {
    const redirected = details.url && details.url !== requestedUrl
    const cached = details.fromCache === true
      || (!redirected && details.statusCode >= 200 && details.statusCode < 300
        && mayServeFromCache(details.responseHeaders))
    if (!cached) {
      urls.delete(requestedUrl)
      return
    }
    if (urls.size >= max) urls.clear()
    urls.add(requestedUrl)
  }

  return {
    has: (url) => urls.has(url),
    record,
    get size() { return urls.size },
  }
}

module.exports = { createLcRequestPacer, createLcCacheMemo }
