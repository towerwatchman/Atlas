import { describe, it, expect } from 'vitest'
import { dedupePreviewsForDisplay } from '../src/components/detail/page/gameDetailUtils.js'

const HASH = '67a0540b2065513472e935c4c383fd4982488e74'

describe('dedupePreviewsForDisplay', () => {
  it('keeps two Steam trailers that share a content hash token', () => {
    const first = `https://video.akamai.steamstatic.com/store_trailers/1743260/397204/${HASH}/1/dash_h264.mpd?t=1`
    const second = `https://video.akamai.steamstatic.com/store_trailers/3930840/1015651824/${HASH}/2/dash_h264.mpd?t=2`

    const result = dedupePreviewsForDisplay([first, second])

    expect(result.map((entry) => entry.url)).toEqual([first, second])
  })

  it('still collapses the same image served with a rotated timestamp', () => {
    const a = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1/ss_${HASH}.1920x1080.jpg?t=1`
    const b = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1/ss_${HASH}.1920x1080.jpg?t=2`

    const result = dedupePreviewsForDisplay([a, b])

    expect(result).toHaveLength(1)
    expect(result[0].url).toBe(a)
    expect(result[0].index).toBe(0)
  })

  it('drops an exactly repeated trailer URL', () => {
    const url = `https://video.akamai.steamstatic.com/store_trailers/1/x/${HASH}/dash_h264.mpd`

    expect(dedupePreviewsForDisplay([url, url])).toHaveLength(1)
  })
})
