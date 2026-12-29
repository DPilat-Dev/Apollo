// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest'
import { createServer } from 'vite'

afterEach(() => vi.unstubAllEnvs())

test("a developer's own Jellyfin address never reaches the preview", async () => {
  vi.stubEnv('VITE_JELLYFIN_SERVER', 'https://real-server.example')
  const server = await createServer({
    configFile: 'preview/vite.config.ts',
    server: { middlewareMode: true, ws: false },
    logLevel: 'silent',
  })
  try {
    const login = await server.transformRequest('/src/routes/Login.tsx')
    expect(login?.code).toContain('VITE_JELLYFIN_SERVER')
    expect(login?.code).not.toContain('real-server.example')
  } finally {
    await server.close()
  }
})
