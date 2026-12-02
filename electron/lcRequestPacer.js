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

module.exports = { createLcRequestPacer }
