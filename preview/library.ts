// A made-up library, answering just enough of Jellyfin's API to use every guest screen.
// Changes such as favorites last until the preview restarts.
type Obj = Record<string, any>
const MIN = 60 * 10_000_000
// All playable items use the same one-minute sample.
const CLIP_TICKS = MIN
// name, year, minutes, scene, colors, genres, rating, overview, episode names
const films: any[] = [
  ['Beyond the Pines', 2024, 112, 'pines', ['#0d2f3f', '#e9a15b', '#0a1d24'], ['Adventure', 'Drama'], 8.1, 'A park ranger follows a trail that isn’t on any map, and finds the town that vanished at the end of it.'],
  ['Low Tide', 2023, 98, 'sea', ['#143a5a', '#f3c98b', '#0b2136'], ['Drama'], 7.6, 'Two sisters reopen their father’s boatyard for one last summer.'],
  ['Night Shift on Io', 2025, 126, 'space', ['#140d2e', '#e7654a', '#070512'], ['Science Fiction', 'Thriller'], 8.4, 'A repair crew on Jupiter’s moon has nine hours to restart a station that doesn’t want to wake up.'],
  ['The Last Tram Home', 2022, 104, 'city', ['#2a1b4a', '#ff8f6b', '#120b24'], ['Romance', 'Comedy'], 7.3, 'Strangers keep missing the same late tram until they stop trying to catch it.'],
  ['Saltwind', 2021, 117, 'dunes', ['#7a2f1d', '#f7c873', '#3a130c'], ['Adventure', 'Action'], 7.8, 'A courier crosses four hundred miles of desert with a letter she isn’t allowed to read.'],
  ['Paper Lanterns', 2020, 101, 'lanterns', ['#3b0f2b', '#ffb35c', '#1a0714'], ['Animation', 'Family'], 8.2, 'A boy who is afraid of the dark becomes the festival’s youngest lamplighter.'],
  ['Cold Harbor Lights', 2024, 109, 'lighthouse', ['#0c2138', '#ffe39a', '#060f1b'], ['Mystery', 'Thriller'], 7.9, 'The lighthouse was switched off in 1974. Last night, every ship saw it.'],
  ['Summit Fever', 2019, 95, 'peaks', ['#2b4a78', '#f6e6e0', '#13233d'], ['Documentary'], 7.4, 'Four amateur climbers, one very bad idea, and the mountain that lets them down gently.'],
]
const shows: any[] = [
  ['The Quiet Hour', 2024, 47, 'lighthouse', ['#1b1640', '#9fd3ff', '#0a0820'], ['Mystery', 'Drama'], 8.7, 'Every night at three, the town of Merrow loses one hour. Nobody agrees on what happens in it.', ['The Clock Stops', 'Merrow', 'What the Baker Saw', 'Three in the Morning']],
  ['Outpost Nine', 2023, 52, 'space', ['#05263a', '#62e0c8', '#02101a'], ['Science Fiction'], 8.3, 'Nine people, eight beds, and a supply ship that is eleven years late.', ['Arrival', 'The Ninth Bed', 'Static', 'Airlock']],
  ['Kitchen Table', 2025, 28, 'city', ['#6a2036', '#ffd08a', '#2b0c16'], ['Comedy'], 7.9, 'Three generations share one flat, one table and no secrets at all.', ['Sunday', 'The Good Plates', 'Guests', 'Leftovers']],
]
const genreNames = ['Adventure', 'Comedy', 'Drama', 'Mystery', 'Science Fiction', 'Thriller']
const items = new Map<string, Obj>()
const art = new Map<string, { t: string; scene: string; c: string[] }>()
const user = {
  Id: 'viewer', Name: 'you@example.com', ServerId: 'demo', HasPassword: true, HasConfiguredPassword: true,
  Configuration: { PlayDefaultAudioTrack: true, EnableNextEpisodeAutoPlay: true, OrderedViews: [], LatestItemsExcludes: [], MyMediaExcludes: [] },
  Policy: { IsAdministrator: false, EnableMediaPlayback: true, EnableRemoteControlOfOtherUsers: false },
}
const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString()
const cast = ['Mara Ellison', 'Theo Brandt', 'June Okafor', 'Elias Voss', 'Nadia Rahim'].map((Name, i) => (
  { Name, Id: 'p' + i, Type: 'Actor', Role: ['Wren', 'Callum', 'Dr. Osei', 'The Ferryman', 'Ines'][i] }))
const source = (id: string) => [{
  Id: id, Name: '1080p', Container: 'mp4', Protocol: 'File', Type: 'Default', RunTimeTicks: CLIP_TICKS, Bitrate: 4e6, Size: 3e9,
  SupportsDirectPlay: true, SupportsDirectStream: true, SupportsTranscoding: false, MediaStreams: [
    { Type: 'Video', Index: 0, Codec: 'h264', Width: 1920, Height: 1080, DisplayTitle: '1080p H264 SDR', VideoRange: 'SDR', IsDefault: true },
    { Type: 'Audio', Index: 1, Codec: 'aac', Language: 'eng', Channels: 2, DisplayTitle: 'English - Stereo', IsDefault: true }],
}]
const base = (Id: string, n: number, a: any[]): Obj => ({
  Id, ServerId: 'demo', Name: a[0], SortName: a[0].replace(/^The /, ''), ProductionYear: a[1], PremiereDate: a[1] + '-05-10T00:00:00Z',
  DateCreated: daysAgo(n * 3 + 1), Genres: a[5], GenreItems: a[5].map((g: string) => ({ Name: g, Id: g })), CommunityRating: a[6],
  OfficialRating: 'PG-13', Overview: a[7], People: cast, Studios: [], ImageTags: { Primary: 'x' }, BackdropImageTags: ['x'], ImageBlurHashes: {},
  UserData: { PlaybackPositionTicks: 0, PlayCount: 0, IsFavorite: false, Played: false, Key: Id },
})
films.forEach((a, i) => {
  const Id = 'film' + i
  items.set(Id, { ...base(Id, i, a), Type: 'Movie', MediaType: 'Video', ParentId: 'movies', RunTimeTicks: CLIP_TICKS, MediaSources: source(Id), Chapters: [] })
  art.set(Id, { t: a[0], scene: a[3], c: a[4] })
})
shows.forEach((a, i) => {
  const Id = 'show' + i
  items.set(Id, { ...base(Id, i + 1, a), Type: 'Series', ParentId: 'shows', RunTimeTicks: a[2] * MIN, ChildCount: 2, RecursiveItemCount: 8,
    Status: 'Continuing', UserData: { UnplayedItemCount: 7, IsFavorite: false, Played: false, Key: Id } })
  art.set(Id, { t: a[0], scene: a[3], c: a[4] })
  for (const s of [1, 2]) {
    const sid = Id + 's' + s
    items.set(sid, { Id: sid, Name: 'Season ' + s, Type: 'Season', IndexNumber: s, SeriesId: Id, SeriesName: a[0], ParentId: Id,
      ImageTags: { Primary: 'x' }, UserData: { UnplayedItemCount: 4, Played: false } })
    art.set(sid, art.get(Id)!)
    a[8].forEach((name: string, e: number) => {
      const eid = sid + 'e' + (e + 1)
      items.set(eid, { ...base(eid, e, a), Name: s === 1 ? name : name + ', Again', Type: 'Episode', MediaType: 'Video', IndexNumber: e + 1,
        ParentIndexNumber: s, SeasonId: sid, SeasonName: 'Season ' + s, SeriesId: Id, SeriesName: a[0], SeriesPrimaryImageTag: 'x',
        ParentBackdropItemId: Id, ParentBackdropImageTags: ['x'], BackdropImageTags: [], ParentId: sid,
        RunTimeTicks: CLIP_TICKS, MediaSources: source(eid), Chapters: [] })
      art.set(eid, { t: '', scene: ['pines', 'sea', 'city', 'peaks'][e], c: a[4] })
    })
  }
})
const get = (id: string) => items.get(id)!
function watchedTo(id: string, share: number) {
  const x = get(id)
  Object.assign(x.UserData, { PlaybackPositionTicks: Math.round(x.RunTimeTicks * share), PlayedPercentage: share * 100, LastPlayedDate: daysAgo(1) })
}
watchedTo('film2', 0.42)
watchedTo('show0s1e2', 0.65)
watchedTo('film5', 0.2)
for (const id of ['film3', 'film7', 'show0s1e1']) Object.assign(get(id).UserData, { Played: true, PlayCount: 1, LastPlayedDate: daysAgo(4) })
get('film0').UserData.IsFavorite = get('show1').UserData.IsFavorite = true

const views = [
  { Id: 'movies', Name: 'Movies', CollectionType: 'movies', Type: 'CollectionFolder' },
  { Id: 'shows', Name: 'TV Shows', CollectionType: 'tvshows', Type: 'CollectionFolder' },
]
views.forEach(v => items.set(v.Id, v))

function scene(kind: string, c: string[], w: number, h: number): string {
  const y = h * 0.62, r = Math.min(w, h)
  const rnd = (i: number) => { const x = Math.sin(i * 91.7) * 43758.5; return x - Math.floor(x) }
  const many = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('')
  const ridge = (top: number, amp: number, step: number, fill: string, seed: number, sharp = false) => {
    let d = `M0 ${h}V${top}`
    for (let i = 0, x = 0; x < w + step; i++, x += step) {
      d += sharp ? `L${x + step / 2} ${top - amp * (0.4 + rnd(i + seed))}L${x + step} ${top}`
        : `Q${x + step / 2} ${top - amp * (rnd(i + seed) * 2 - 0.7)} ${x + step} ${top}`
    }
    return `<path d="${d}V${h}Z" fill="${fill}"/>`
  }
  const stars = many(60, i => `<circle cx="${rnd(i) * w}" cy="${rnd(i + 99) * y}" r="${r * (0.001 + rnd(i + 7) * 0.0025)}" fill="#fff" opacity="${0.3 + rnd(i + 3) * 0.6}"/>`)
  const sun = (cx: number, cy: number, s: number) => `<circle cx="${w * cx}" cy="${h * cy}" r="${r * s * 2.2}" fill="${c[1]}" opacity=".16"/><circle cx="${w * cx}" cy="${h * cy}" r="${r * s}" fill="${c[1]}"/>`
  switch (kind) {
    case 'pines':
      return sun(0.66, 0.42, 0.12) + ridge(y, h * 0.2, w / 5, c[0], 3, true) + ridge(h * 0.76, h * 0.16, r / 11, c[2] + 'dd', 11, true) + ridge(h * 0.9, h * 0.2, r / 8, c[2], 31, true)
    case 'peaks':
      return sun(0.3, 0.26, 0.07) + ridge(y, h * 0.42, w / 3, c[1] + 'aa', 8, true) + ridge(h * 0.74, h * 0.32, w / 4, c[0], 21, true) + ridge(h * 0.9, h * 0.16, w / 5, c[2], 5, true)
    case 'sea':
      return sun(0.6, 0.52, 0.13) + `<rect y="${y}" width="${w}" height="${h}" fill="${c[2]}"/>` +
        many(12, i => `<rect x="${w * 0.6 - r * 0.15 * (1 + rnd(i + 4))}" y="${y + i * h * 0.026}" width="${r * 0.3 * (1 + rnd(i + 4))}" height="${h * 0.006}" rx="3" fill="${c[1]}" opacity="${0.7 - i * 0.05}"/>`) +
        `<path d="M${w * 0.2} ${y + h * 0.05}h${r * 0.26}l${-r * 0.05} ${r * 0.05}h${-r * 0.16}zM${w * 0.2 + r * 0.12} ${y + h * 0.04}v${-r * 0.3}l${r * 0.13} ${r * 0.27}z" fill="#081019"/>`
    case 'dunes':
      return sun(0.72, 0.3, 0.1) + ridge(y, h * 0.1, w / 2, c[1] + '88', 2) + ridge(h * 0.74, h * 0.14, w / 1.6, c[0], 9) + ridge(h * 0.88, h * 0.1, w / 1.3, c[2], 14)
    case 'space': {
      const x = w * 0.68, t = h * 0.34
      return stars + `<circle cx="${x}" cy="${t}" r="${r * 0.27}" fill="${c[1]}"/><circle cx="${x + r * 0.08}" cy="${t + r * 0.05}" r="${r * 0.2}" fill="${c[2]}" opacity=".35"/>` +
        `<ellipse cx="${x}" cy="${t}" rx="${r * 0.44}" ry="${r * 0.07}" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="${r * 0.012}" transform="rotate(-16 ${x} ${t})"/>` + ridge(h * 0.82, h * 0.07, w / 6, '#000', 6)
    }
    case 'lighthouse': {
      const x = w * 0.7
      return stars + `<path d="M${x} ${h * 0.36}L0 ${h * 0.18}V${h * 0.44}z" fill="${c[1]}" opacity=".3"/><path d="M${x - r * 0.035} ${h * 0.39}h${r * 0.07}l${r * 0.025} ${h * 0.42}h${-r * 0.12}z" fill="#e9e6df"/>` +
        `<rect x="${x - r * 0.04}" y="${h * 0.335}" width="${r * 0.08}" height="${h * 0.06}" fill="${c[1]}"/><path d="M${x - r * 0.05} ${h * 0.335}h${r * 0.1}l${-r * 0.05} ${-r * 0.05}z" fill="#8e2a2a"/>` + ridge(h * 0.8, h * 0.08, w / 3, c[2], 4)
    }
    case 'lanterns':
      return stars + many(15, i => {
        const s = r * (0.025 + rnd(i) * 0.05), x = rnd(i + 20) * w, t = h * (0.05 + rnd(i + 40) * 0.7)
        return `<circle cx="${x}" cy="${t}" r="${s * 2}" fill="${c[1]}" opacity=".16"/><rect x="${x - s * 0.7}" y="${t - s}" width="${s * 1.4}" height="${s * 2}" rx="${s * 0.4}" fill="${c[1]}"/>`
      }) + ridge(h * 0.88, h * 0.1, w / 7, c[2], 9, true)
    default:
      return stars + many(16, i => {
        const bw = w / 13, bh = h * (0.22 + rnd(i) * 0.36), x = i * bw * 0.86
        return `<rect x="${x}" y="${h - bh}" width="${bw}" height="${bh}" fill="${i % 2 ? c[2] : '#0b0716'}"/>` + many(14, k => rnd(i * 20 + k) > 0.5
          ? `<rect x="${x + bw * (0.15 + (k % 3) * 0.27)}" y="${h - bh + bw * (0.2 + Math.floor(k / 3) * 0.34)}" width="${bw * 0.13}" height="${bw * 0.17}" fill="${c[1]}" opacity=".85"/>` : '')
      })
  }
}

const drawn = new Map<string, string>()
export function picture(id: string, type: string): string {
  const key = id + type
  if (drawn.has(key)) return drawn.get(key)!
  const a = art.get(id) ?? art.get('film0')!
  const poster = type === 'Primary' && !/e\d$/.test(id)
  const [w, h] = poster ? [600, 900] : [1600, 900]
  let title = ''
  if (poster) {
    const lines: string[] = []
    for (const word of a.t.split(' ')) {
      const last = lines.at(-1)
      if (last && (last + ' ' + word).length < 12) lines[lines.length - 1] += ' ' + word
      else lines.push(word)
    }
    title = '<rect width="600" height="420" fill="url(#t)"/>' + lines.map((line, i) =>
      `<text x="300" y="${112 + i * 76}" text-anchor="middle" font-family="Avenir Next,Futura,Segoe UI,Roboto,sans-serif" font-weight="800" font-size="72" fill="#fff">${line}</text>`).join('')
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${a.c[2]}"/><stop offset=".62" stop-color="${a.c[0]}"/><stop offset="1" stop-color="${a.c[1]}"/></linearGradient>` +
    `<linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop stop-opacity=".55"/><stop offset="1" stop-opacity="0"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#s)"/>${scene(a.scene, a.c, w, h)}${title}</svg>`
  drawn.set(key, svg)
  return svg
}

const list = (Items: Obj[]) => ({ Items, TotalRecordCount: Items.length, StartIndex: 0 })
const episodes = (id: string, season?: string | null) =>
  [...items.values()].filter(x => x.Type === 'Episode' && x.SeriesId === id && (!season || x.SeasonId === season))

function search(p: URLSearchParams) {
  const all = (k: string) => p.getAll(k).flatMap(v => v.split(/[,|]/)).filter(Boolean)
  const types = all('includeItemTypes'), ids = all('ids'), parent = p.get('parentId'), genres = all('genres')
  const term = p.get('searchTerm')?.toLowerCase(), by = all('sortBy')[0], down = all('sortOrder')[0] === 'Descending' ? -1 : 1
  let found = [...items.values()].filter(x => ['Movie', 'Series', 'Episode'].includes(x.Type))
  found = ids.length ? ids.map(get).filter(Boolean) : found.filter(x => types.length ? types.includes(x.Type) : x.Type !== 'Episode')
  if (parent) found = found.filter(x => x.ParentId === parent || (parent === 'shows' && x.SeriesId))
  if (p.get('isPlayed')) found = found.filter(x => String(!!x.UserData.Played) === p.get('isPlayed'))
  if (p.get('isFavorite') === 'true' || all('filters').includes('IsFavorite')) found = found.filter(x => x.UserData.IsFavorite)
  if (genres.length) found = found.filter(x => x.Genres?.some((g: string) => genres.includes(g)))
  if (term) found = found.filter(x => `${x.Name} ${x.SeriesName ?? ''}`.toLowerCase().includes(term))
  if (by && by !== 'Random') {
    const value = (x: Obj) => (by === 'DatePlayed' ? x.UserData.LastPlayedDate : x[by]) ?? ''
    found = [...found].sort((a, b) => (value(a) > value(b) ? 1 : value(a) < value(b) ? -1 : 0) * down)
  }
  const start = Number(p.get('startIndex') ?? 0)
  return { Items: found.slice(start, start + Number(p.get('limit') ?? 200)), TotalRecordCount: found.length, StartIndex: start }
}

/** A number is a bare status code; anything else is the JSON reply. */
export function answer(path: string, p: URLSearchParams, method: string, body: Obj): any {
  let m: RegExpMatchArray | null
  switch (path) {
    case '/Users/AuthenticateByName': return body.Pw === 'wrong' ? 401 : { AccessToken: 'demo', ServerId: 'demo', User: user }
    case '/Users/Me': return user
    case '/UserViews': return list(views)
    case '/UserItems/Resume': return list([...items.values()].filter(x => x.UserData?.PlaybackPositionTicks > 0))
    case '/Shows/NextUp': {
      const id = p.get('seriesId')
      return list(id ? [get(id === 'show0' ? 'show0s1e2' : id + 's1e1')] : [get('show1s1e1'), get('show2s1e1')])
    }
    case '/Items/Latest': return search(new URLSearchParams({ parentId: p.get('parentId') ?? '', sortBy: 'DateCreated', sortOrder: 'Descending' })).Items
    case '/Items': return search(p)
    case '/Items/Filters':
    case '/Items/Filters2': return { Genres: genreNames, Tags: [], OfficialRatings: ['PG-13'], Years: [2025, 2024, 2023, 2022, 2021, 2020, 2019] }
    case '/Genres': return list(genreNames.map(Name => ({ Name, Id: Name, Type: 'Genre' })))
    case '/QuickConnect/Enabled': return true
    case '/QuickConnect/Authorize': return p.get('code') === '111111' ? 404 : true
    case '/Branding/Configuration': return {}
    case '/System/Info':
    case '/System/Info/Public': return { ServerName: 'Liteflix preview', Version: '12.4.0', Id: 'demo' }
    case '/GetUtcTime': { const t = new Date().toISOString(); return { RequestReceptionTime: t, ResponseTransmissionTime: t } }
  }
  if (path.startsWith('/DisplayPreferences')) return method === 'POST' ? 204 : { Id: 'x', CustomPrefs: {} }
  if (path.startsWith('/Sessions/Playing')) return 204
  if ((m = path.match(/^\/Persons\/(.+)/))) return { Id: 'p0', Name: decodeURIComponent(m[1]), Type: 'Person', Overview: 'A made-up actor for the preview.', ImageTags: {}, UserData: {} }
  if ((m = path.match(/^\/Shows\/(\w+)\/Seasons/))) return list([get(m[1] + 's1'), get(m[1] + 's2')].filter(Boolean))
  if ((m = path.match(/^\/Shows\/(\w+)\/Episodes/))) return list(episodes(m[1], p.get('seasonId')))
  if ((m = path.match(/^\/Items\/(\w+)\/PlaybackInfo/))) return { PlaySessionId: 'demo', MediaSources: source(m[1]) }
  if ((m = path.match(/^\/Items\/(\w+)\/Similar/))) { const x = get(m[1]); return list([...items.values()].filter(y => y.Type === x?.Type && y !== x)) }
  if (/^\/Items\/\w+\/(LocalTrailers|SpecialFeatures)/.test(path)) return []
  if ((m = path.match(/^\/Items\/(\w+)$/))) return get(m[1]) ?? 404
  if ((m = path.match(/^\/User(Favorite|Played)Items\/(\w+)/))) {
    const d = get(m[2]).UserData
    d[m[1] === 'Favorite' ? 'IsFavorite' : 'Played'] = method === 'POST'
    if (m[1] === 'Played') d.PlaybackPositionTicks = d.PlayedPercentage = 0
    return { ...d }
  }
  if ((m = path.match(/^\/UserItems\/(\w+)\/UserData/))) return Object.assign(get(m[1]).UserData, body)
  return method === 'GET' ? list([]) : 204
}

