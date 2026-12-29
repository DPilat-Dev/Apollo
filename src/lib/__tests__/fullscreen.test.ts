import { afterEach, expect, it, vi } from 'vitest'
import { canFullscreen, enterPageFullscreen, toggleFullscreen } from '../fullscreen'

afterEach(() => vi.unstubAllGlobals())

const throws = () => { throw new TypeError('not here') }

function page(root: object, rest: object = {}) {
  vi.stubGlobal('document', { documentElement: root, fullscreenElement: null, ...rest })
}

it('offers fullscreen when the video supports native fullscreen on its own', async () => {
  const webkitEnterFullscreen = vi.fn()
  class NativeVideo {
    webkitEnterFullscreen() {
      webkitEnterFullscreen()
    }
  }

  page({})
  vi.stubGlobal('HTMLVideoElement', NativeVideo)
  expect(canFullscreen()).toBe(true)
  await toggleFullscreen(new NativeVideo() as unknown as HTMLVideoElement)
  expect(webkitEnterFullscreen).toHaveBeenCalledOnce()
})

it('uses the page fullscreen controls when the browser supports them', async () => {
  const requestFullscreen = vi.fn()
  const exitFullscreen = vi.fn()
  const webkitEnterFullscreen = vi.fn()
  const video = { webkitEnterFullscreen } as unknown as HTMLVideoElement

  page({ requestFullscreen })
  await toggleFullscreen(video)
  expect(requestFullscreen).toHaveBeenCalledOnce()
  expect(webkitEnterFullscreen).not.toHaveBeenCalled()

  page({ requestFullscreen }, { fullscreenElement: {}, exitFullscreen })
  await toggleFullscreen(video)
  expect(exitFullscreen).toHaveBeenCalledOnce()
  expect(requestFullscreen).toHaveBeenCalledOnce()
})

it.each([['throws', throws], ['rejects', () => Promise.reject(new Error('no'))]])(
  'survives a browser whose requestFullscreen %s',
  async (_, requestFullscreen) => {
    page({ requestFullscreen })
    await expect(enterPageFullscreen()).resolves.toBeUndefined()
    await expect(toggleFullscreen(null)).resolves.toBeUndefined()
  },
)

it.each([['is missing', undefined], ['throws', throws]])(
  'survives a browser whose exitFullscreen %s',
  async (_, exitFullscreen) => {
    page({}, { fullscreenElement: {}, exitFullscreen })
    await expect(toggleFullscreen(null)).resolves.toBeUndefined()
  },
)

it('opens the native player only from the button, and survives it refusing', async () => {
  page({})
  const webkitEnterFullscreen = vi.fn(throws)
  await enterPageFullscreen()
  expect(webkitEnterFullscreen).not.toHaveBeenCalled()
  await toggleFullscreen({ webkitEnterFullscreen } as unknown as HTMLVideoElement)
  expect(webkitEnterFullscreen).toHaveBeenCalledOnce()
})
