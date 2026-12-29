import { createReadStream, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { fileURLToPath } from 'node:url'
import { mergeConfig, type Plugin } from 'vite'
import base from '../vite.config.ts'
import { answer, picture } from './library.ts'

const clip = fileURLToPath(new URL('./sample.mp4', import.meta.url))

function sendClip(req: IncomingMessage, res: ServerResponse) {
  const { size } = statSync(clip)
  // Safari only plays video from a server that honors byte ranges.
  const range = /^bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '')
  const start = range ? Number(range[1]) : 0
  const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  if (start > end) return res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end()
  res.writeHead(range ? 206 : 200, {
    'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
    ...(range && { 'Content-Range': `bytes ${start}-${end}/${size}` }),
  })
  createReadStream(clip, { start, end }).pipe(res)
}

async function readJson(req: IncomingMessage) {
  let text = ''
  for await (const chunk of req) text += chunk
  try { return JSON.parse(text) } catch { return {} }
}

/** Stands in for the site's server and Jellyfin. No request leaves this process. */
const madeUpServer: Plugin = {
  name: 'liteflix-preview',
  enforce: 'pre',
  configureServer({ middlewares }) {
    middlewares.use(async (req, res, next) => {
      const url = new URL(req.url ?? '/', 'http://preview')
      const json = (value: unknown) => res.setHeader('Content-Type', 'application/json').end(JSON.stringify(value))
      if (url.pathname === '/__liteflix/config') {
        return json({ jellyseerrConfigured: false, inviteUrl: process.env.PREVIEW_INVITE_URL, appServerUrl: 'https://liteflix.net' })
      }
      if (/^\/(jellyseerr|__liteflix)\//.test(url.pathname)) return res.writeHead(404).end()
      if (!url.pathname.startsWith('/jf/')) return next()

      const path = url.pathname.slice(3)
      const image = /^\/Items\/(\w+)\/Images\/(\w+)/.exec(path)
      if (image) return res.setHeader('Content-Type', 'image/svg+xml').end(picture(image[1], image[2]))
      if (/^\/Videos\/.*\/stream\.mp4$/.test(path)) return sendClip(req, res)
      if (path === '/Playback/BitrateTest') return res.end(Buffer.alloc(Math.min(Number(url.searchParams.get('size')) || 1e5, 1e6)))

      const reply = answer(path, url.searchParams, req.method ?? 'GET', await readJson(req))
      if (typeof reply === 'number') return res.writeHead(reply).end()
      return json(reply)
    })
  },
}

// envPrefix: a developer's own VITE_JELLYFIN_SERVER, exported or in .env, would send sign-ins to a real
// server. No variable has this prefix, so none reaches the page.
export default mergeConfig(base, {
  envPrefix: 'NOT_USED_BY_THE_PREVIEW_',
  plugins: [madeUpServer],
  server: { host: process.env.PREVIEW_HOST ?? '127.0.0.1', port: 5175, strictPort: true },
})
