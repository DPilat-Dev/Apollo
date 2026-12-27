import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models'

/**
 * Which titles the home page banner shows, decided once per visit.
 *
 * The banner is fed by several requests that finish at different times, and one
 * of them comes back in a random order. Working the list out again as each one
 * landed changed the title somebody was already looking at. So the first title
 * is fixed as soon as there is one, the rest are added behind it when the
 * requests have finished, and after that the list stays as it is.
 */
export interface Hero {
  items: BaseItemDto[]
  /** Every request that feeds the list has answered. */
  complete: boolean
}

interface Source {
  data?: BaseItemDto[]
  isFetching: boolean
}

export interface HeroSources {
  resume: Source
  watched: Source
  trending: Source
  recent: Source
}

export const EMPTY_HERO: Hero = { items: [], complete: false }

const HERO_SIZE = 5
/** Fewer personal titles than this and the banner is topped up from the library. */
const ENOUGH = 3

// A hero without wide art looks broken, so art is a hard requirement —
// episodes inherit their series' backdrop, which counts.
const hasArt = (item: BaseItemDto) =>
  Boolean(
    item.Id &&
      (item.BackdropImageTags?.length ||
        (item.ParentBackdropItemId && item.ParentBackdropImageTags?.length)),
  )

/** The next state, or `previous` itself when nothing should change. */
export function nextHero(previous: Hero, sources: HeroSources, seed: number): Hero {
  const { resume, watched, trending, recent } = sources
  if (previous.complete) return previous

  // Resume positions go out of date by being watched, so a copy still being
  // refreshed may offer to resume something just finished. Everything else is
  // safe to show from the copy kept on the device.
  const resumable = resume.isFetching ? [] : (resume.data ?? [])
  const personal = shuffle(unique([...resumable, ...(watched.data ?? [])].filter(hasArt)), seed)
  const personalDone = !resume.isFetching && !watched.isFetching

  // Only once both personal lists have answered is a short one known to be short.
  const topUp = personalDone && personal.length < ENOUGH
  const candidates = topUp
    ? unique([...personal, ...[...(trending.data ?? []), ...(recent.data ?? [])].filter(hasArt)])
    : personal

  const lead = previous.items[0] ?? candidates[0]
  if (!lead) return previous

  const complete = personalDone && (!topUp || (!trending.isFetching && !recent.isFetching))
  if (!complete) return previous.items.length ? previous : { items: [lead], complete }
  return { items: unique([lead, ...candidates]).slice(0, HERO_SIZE), complete }
}

function unique(items: BaseItemDto[]): BaseItemDto[] {
  const seen = new Set<string | undefined>()
  return items.filter((item) => !seen.has(item.Id) && seen.add(item.Id))
}

/** Deterministic shuffle so a fixed seed gives a stable order. */
function shuffle<T>(items: T[], seed: number): T[] {
  const out = [...items]
  let random = seed
  for (let i = out.length - 1; i > 0; i--) {
    // Cheap LCG — this only has to look unordered, not be cryptographic.
    random = (random * 9301 + 49297) % 233280
    const j = Math.floor((random / 233280) * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
