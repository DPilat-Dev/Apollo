import { expect, test } from 'vitest'
import { answer, picture } from './library'

const ask = (path: string, query = '') => answer(path, new URLSearchParams(query), 'GET', {})

test('every title in the made-up library opens and has a picture', () => {
  const { Items } = ask('/Items', 'includeItemTypes=Movie,Series,Episode')
  expect(Items.length).toBeGreaterThan(20)
  for (const { Id } of Items) {
    expect(ask('/Items/' + Id).Id).toBe(Id)
    expect(picture(Id, 'Primary')).toMatch(/^<svg/)
  }
})

test('the wrong password and a wrong TV code show their errors', () => {
  expect(answer('/Users/AuthenticateByName', new URLSearchParams(), 'POST', { Pw: 'wrong' })).toBe(401)
  expect(ask('/QuickConnect/Authorize', 'code=111111')).toBe(404)
})

test('sample resume points fit the one-minute stream', () => {
  for (const item of ask('/UserItems/Resume').Items) {
    const playback = ask('/Items/' + item.Id + '/PlaybackInfo')
    expect(playback.MediaSources[0].RunTimeTicks).toBe(600_000_000)
    expect(item.RunTimeTicks).toBe(playback.MediaSources[0].RunTimeTicks)
    expect(item.UserData.PlaybackPositionTicks).toBeGreaterThan(0)
    expect(item.UserData.PlaybackPositionTicks).toBeLessThan(item.RunTimeTicks)
  }
})
