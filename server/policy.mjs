// Jellyfin replaces the whole policy. Serialize the read and write together
// across all browser sessions using this Liteflix server.
const pending = new Map()
const flags = new Set([
  'IsAdministrator', 'IsDisabled', 'IsHidden', 'EnableRemoteAccess',
  'EnableContentDownloading', 'EnableMediaPlayback', 'EnableVideoPlaybackTranscoding',
])

export async function patchPolicy(req, res, base, id) {
  const reply = (status, data) => {
    res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  if (!req.headers.authorization) return reply(401)
  let edit
  try {
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 1024) return reply(413)
    }
    edit = JSON.parse(body)
  } catch {
    return reply(400)
  }
  if (!flags.has(edit?.key) || typeof edit.value !== 'boolean') return reply(400)

  const url = base + '/Users/' + id
  const lock = base + '/' + id.toLowerCase().replaceAll('-', '')
  const save = async () => {
    if (res.destroyed) return
    const options = {
      headers: { Authorization: req.headers.authorization, 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    }
    const current = await fetch(url, options)
    if (!current.ok) {
      await current.body?.cancel()
      return reply(current.status)
    }
    const user = await current.json()
    if (user.Id !== id || !user.Policy || typeof user.Policy !== 'object' || Array.isArray(user.Policy)) {
      return reply(502)
    }
    const policy = { ...user.Policy, [edit.key]: edit.value }
    const saved = await fetch(url + '/Policy', {
      ...options, method: 'POST', body: JSON.stringify(policy),
    })
    await saved.body?.cancel()
    if (!saved.ok) return reply(saved.status)
    reply(200, policy)
  }
  const prior = pending.get(lock) ?? Promise.resolve()
  const task = prior.then(save).catch(() => reply(502))
  pending.set(lock, task)
  try {
    await task
  } finally {
    if (pending.get(lock) === task) pending.delete(lock)
  }
}
