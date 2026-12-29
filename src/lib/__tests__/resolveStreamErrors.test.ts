import { afterEach, describe, expect, it, vi } from 'vitest'
import { JellyfinApi } from '../api'
import { resolveStream } from '../playback'

/**
 * What `resolveStream` does when the server has said no.
 *
 * `/PlaybackInfo` answers 200 with an `ErrorCode` when Jellyfin will not serve
 * something, and it may put `MediaSources` in the same reply. Reading only the
 * sources — which is what this did — meant building a URL out of a refusal and
 * then waiting on a stream that was never going to start. The spinner stayed
 * up until the viewer gave up, because nothing in the chain ever threw.
 */

const api = new JellyfinApi({ server: 'http://s', userId: 'u', userName: 'D', token: 't' })

/** The profile probes codecs with a real <video>; node has none. */
function stubDocument() {
  vi.stubGlobal('document', { createElement: () => ({ canPlayType: () => '' }) })
}

/** Answers every PlaybackInfo with exactly this body. */
function stubReply(body: unknown) {
  stubDocument()
  vi.stubGlobal('fetch', () =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  )
}

/** A source that looks perfectly playable, so only the ErrorCode can fail it. */
const playableSource = {
  Id: 'src-1',
  Container: 'mkv',
  SupportsDirectPlay: true,
  SupportsDirectStream: true,
}

afterEach(() => vi.unstubAllGlobals())

describe('resolveStream when the server reports an error code', () => {
  it('refuses rather than building a URL out of NotAllowed', async () => {
    stubReply({ ErrorCode: 'NotAllowed', MediaSources: [playableSource], PlaySessionId: 'p' })
    await expect(resolveStream(api, 'item-1')).rejects.toThrow(/not allow/i)
  })

  it('refuses on NoCompatibleStream even with a source attached', async () => {
    /*
      The combination that caused this. A source is present and claims direct
      play, so every check the resolver had passed, and the <video> was handed
      a URL the server had already declined to serve.
    */
    stubReply({ ErrorCode: 'NoCompatibleStream', MediaSources: [playableSource] })
    await expect(resolveStream(api, 'item-1')).rejects.toThrow(/could not produce a stream/i)
  })

  it('refuses on RateLimitExceeded, and says waiting is the fix', async () => {
    stubReply({ ErrorCode: 'RateLimitExceeded', MediaSources: [playableSource] })
    await expect(resolveStream(api, 'item-1')).rejects.toThrow(/again in a moment/i)
  })

  it('reports a code it has never seen rather than playing on', async () => {
    stubReply({ ErrorCode: 'SomethingNew', MediaSources: [playableSource] })
    await expect(resolveStream(api, 'item-1')).rejects.toThrow(/SomethingNew/)
  })

  it('checks the code before the sources, so the message names the real cause', async () => {
    // With no sources *and* a code, the old "no playable media source" would
    // win and describe a symptom instead of the refusal that produced it.
    stubReply({ ErrorCode: 'NotAllowed', MediaSources: [] })
    await expect(resolveStream(api, 'item-1')).rejects.toThrow(/not allow/i)
  })

  it('plays normally when there is no error code', async () => {
    // The ordinary path, and the one a careless guard would break.
    stubReply({ MediaSources: [playableSource], PlaySessionId: 'p' })
    const plan = await resolveStream(api, 'item-1')
    expect(plan.playMethod).toBe('DirectPlay')
    expect(plan.url).toContain('/Videos/item-1/stream.mkv')
  })

  it('treats an explicitly empty error code as no error', async () => {
    // Some servers send "" rather than omitting the field.
    stubReply({ ErrorCode: '', MediaSources: [playableSource] })
    await expect(resolveStream(api, 'item-1')).resolves.toBeTruthy()
  })
})
