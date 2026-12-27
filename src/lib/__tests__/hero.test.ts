import { describe, expect, it } from 'vitest'
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models'
import { EMPTY_HERO, nextHero, type HeroSources } from '../hero'

const items = (...ids: string[]): BaseItemDto[] =>
  ids.map((Id) => ({ Id, BackdropImageTags: ['art'] }))
const waiting = { isFetching: true }
const done = (...ids: string[]) => ({ data: items(...ids), isFetching: false })
const refreshing = (...ids: string[]) => ({ data: items(...ids), isFetching: true })

const sources = (over: Partial<HeroSources>): HeroSources => ({
  resume: waiting, watched: waiting, trending: waiting, recent: waiting, ...over,
})
const ids = (hero: { items: BaseItemDto[] }) => hero.items.map((i) => i.Id)

describe('nextHero', () => {
  it('keeps the first title when the other list arrives, and adds the rest behind it', () => {
    for (let seed = 0; seed < 1; seed += 0.05) {
      const first = nextHero(EMPTY_HERO, sources({ watched: done('a', 'b', 'c') }), seed)
      expect(first.items).toHaveLength(1)
      const full = nextHero(first, sources({ watched: done('a', 'b', 'c'), resume: done('x', 'y', 'z') }), seed)
      expect(full.items[0]).toBe(first.items[0])
      expect(full.items).toHaveLength(5)
      expect(new Set(ids(full)).size).toBe(5)
    }
  })

  it('keeps a title from the stored copy when the refresh brings different ones', () => {
    const first = nextHero(EMPTY_HERO, sources({ watched: refreshing('old1', 'old2') }), 0.4)
    const full = nextHero(first, sources({ watched: done('n1', 'n2', 'n3'), resume: done() }), 0.4)
    expect(full.items[0]).toBe(first.items[0])
    expect(ids(full).slice(1).sort()).toEqual(['n1', 'n2', 'n3'])
  })

  it('stays put once complete', () => {
    const full = nextHero(EMPTY_HERO, sources({ watched: done('a', 'b', 'c'), resume: done() }), 0.4)
    expect(full.complete).toBe(true)
    expect(nextHero(full, sources({ watched: done('d', 'e', 'f'), resume: done('g') }), 0.4)).toBe(full)
  })

  it('does not offer a resume position that is still being refreshed', () => {
    const state = nextHero(EMPTY_HERO, sources({ resume: refreshing('finished') }), 0.4)
    expect(state).toBe(EMPTY_HERO)
  })

  it('uses library titles only after both personal lists have answered', () => {
    const library = { trending: done('t1', 't2'), recent: done('r1') }
    expect(nextHero(EMPTY_HERO, sources({ ...library, resume: done() }), 0.4)).toBe(EMPTY_HERO)
    const full = nextHero(EMPTY_HERO, sources({ ...library, resume: done('mine'), watched: done() }), 0.4)
    expect(ids(full)).toEqual(['mine', 't1', 't2', 'r1'])
  })

  it('skips titles without wide art', () => {
    const orphan = { Id: 'orphan', ParentBackdropImageTags: ['art'] }
    const watched = { data: [{ Id: 'bare' }, orphan, ...items('a')], isFetching: false }
    expect(ids(nextHero(EMPTY_HERO, sources({ watched }), 0.4))).toEqual(['a'])
  })
})
