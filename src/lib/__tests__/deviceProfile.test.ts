import { afterEach, describe, expect, it, vi } from 'vitest'
import { deviceProfile } from '../api'

/**
 * What the server is told this browser can play.
 *
 * This file exists because of a bug that was invisible from both ends. Apollo
 * probed `canPlayType('video/mp4; codecs="av01…")`, Chrome truthfully said
 * yes, and that yes was then handed to the server attached to a profile whose
 * HLS container was MPEG-TS. The server believed it and remuxed AV1 into TS.
 *
 * Nothing reported a failure. hls.js demuxes TS in JavaScript and its demuxer
 * has parsers for AVC and HEVC only, so it extracted the audio, found no video
 * track it recognised, and carried on: no error event, no console warning,
 * `readyState` 4, thirty seconds buffered, `videoWidth` 0, zero frames
 * decoded. Every AV1 title in the library was a black screen with sound.
 *
 * So the rule these tests hold is narrow and absolute: a codec may only be
 * named in a profile whose container can actually carry it to a decoder.
 */

/*
  These tests run in node, like the rest of this suite, so the browser the
  profile is built from is supplied rather than present. `deviceProfile` asks
  exactly two things — a `<video>` element's `canPlayType` and `MediaSource` —
  and stubbing those two is the whole of what a DOM would be needed for.
*/
function browser(canPlayType: (type: string) => string, mediaSource: unknown) {
  vi.stubGlobal('document', { createElement: () => ({ canPlayType }) })
  vi.stubGlobal('MediaSource', mediaSource)
}

/** A browser that plays everything, which is what makes the TS list a choice. */
function allCodecs() {
  browser(() => 'probably', { isTypeSupported: () => true })
}

/** Only H.264, and no MSE at all — the far end of the range. */
function h264Only() {
  browser((type) => (type.includes('avc1') ? 'probably' : ''), undefined)
}

type Profile = {
  Container?: string
  Type?: string
  Protocol?: string
  VideoCodec?: string
}

const hlsVideo = (profiles: Profile[]) =>
  profiles.filter((p) => p.Type === 'Video' && p.Protocol === 'hls')

const codecsOf = (p: Profile | undefined) => (p?.VideoCodec ?? '').split(',').filter(Boolean)

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the HLS transcoding profiles', () => {
  it('never offers AV1 in an MPEG-TS segment', () => {
    allCodecs()
    const ts = hlsVideo(deviceProfile().TranscodingProfiles).filter((p) => p.Container === 'ts')

    // The whole bug, in one assertion. hls.js cannot demux AV1 out of TS, and
    // it fails by producing silence from the video track rather than an error.
    expect(ts.length).toBeGreaterThan(0)
    for (const profile of ts) {
      expect(codecsOf(profile)).not.toContain('av1')
    }
  })

  it('keeps HEVC out of MPEG-TS too, as jellyfin-web does in a browser', () => {
    // jellyfin-web allows HEVC in TS only on Tizen, webOS and Vidaa. Apollo is
    // a browser client, and this path was never verified here either — so it
    // goes down the fMP4 route with AV1 rather than being assumed to work.
    allCodecs()
    const ts = hlsVideo(deviceProfile().TranscodingProfiles).filter((p) => p.Container === 'ts')
    for (const profile of ts) {
      expect(codecsOf(profile)).toEqual(['h264'])
    }
  })

  it('offers AV1 in fMP4, which is how it reaches the decoder intact', () => {
    allCodecs()
    const fmp4 = hlsVideo(deviceProfile().TranscodingProfiles).find((p) => p.Container === 'mp4')

    // Without this the server transcodes AV1 to H.264 instead: correct
    // picture, but CPU spent every play undoing a perfectly good encode.
    expect(codecsOf(fmp4)).toContain('av1')
    expect(codecsOf(fmp4)).toContain('hevc')
  })

  /*
    Both HLS profiles name h264, and Jellyfin takes the first that can carry
    the codec it picked. fMP4 has to come first or the TS entry wins every
    ordinary stream and the new profile is never reached.
  */
  it('puts fMP4 ahead of MPEG-TS, because the first match wins', () => {
    allCodecs()
    const containers = hlsVideo(deviceProfile().TranscodingProfiles).map((p) => p.Container)
    expect(containers).toEqual(['mp4', 'ts'])
  })

  it('still has a working profile where there is no MSE to feed', () => {
    h264Only()
    const hls = hlsVideo(deviceProfile().TranscodingProfiles)

    // TS is the fallback, not dead code — and it degrades to the one codec
    // that has always worked rather than to nothing at all.
    expect(hls.map((p) => p.Container)).toEqual(['ts'])
    expect(codecsOf(hls[0])).toEqual(['h264'])
  })

  it('does not name a codec the browser said it cannot decode', () => {
    h264Only()
    for (const profile of deviceProfile().TranscodingProfiles as Profile[]) {
      expect(codecsOf(profile)).not.toContain('av1')
      expect(codecsOf(profile)).not.toContain('hevc')
    }
  })
})

describe('the direct play profiles', () => {
  /*
    Untouched by the fix and asserted so they stay that way. An MP4 or WebM
    file holding AV1 is handed to the media element whole — no hls.js, no
    demuxing in JavaScript — and Chrome decodes it natively. The bug was never
    about AV1; it was about the container it was being poured into.
  */
  it('still direct-plays AV1 from a real MP4 container', () => {
    allCodecs()
    const mp4 = (deviceProfile().DirectPlayProfiles as Profile[]).find(
      (p) => p.Container === 'mp4,m4v',
    )
    expect(codecsOf(mp4)).toContain('av1')
  })
})
