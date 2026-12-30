import { afterEach, expect, it, vi } from 'vitest'
import { JellyfinApi } from '../api'

const api = new JellyfinApi({ server: 'http://s', userId: 'u', userName: 'D', token: 't' })

afterEach(() => vi.unstubAllGlobals())

it.each([
  { Id: 'target', Type: 'Movie' },
  { Id: 'other', Type: 'Playlist' },
])('refuses deletion when a fresh lookup returns $Type $Id', async item => {
  const request = vi.fn().mockResolvedValue(Response.json(item))
  vi.stubGlobal('fetch', request)
  await expect(api.deletePlaylist('target')).rejects.toThrow('Expected a playlist')
  expect(request).toHaveBeenCalledTimes(1)
  expect(request.mock.calls[0][1].method).not.toBe('DELETE')
})

it('deletes a confirmed playlist after checking its current type', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ Id: 'target', Type: 'Playlist' }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', request)
  await api.deletePlaylist('target')
  expect(request.mock.calls[1][1].method).toBe('DELETE')
})

it('rejects an empty page only while more records are expected', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ Items: [], TotalRecordCount: 2 }))
  await expect(api.items({ startIndex: 1 })).rejects.toThrow('incomplete page')
  await expect(api.items({ startIndex: 2 })).resolves.toMatchObject({ Items: [] })
})
