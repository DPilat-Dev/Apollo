import { expect, test, type Page } from '@playwright/test'

async function open(page: Page, links: Record<string, string>) {
  await page.route('**/__liteflix/config', route => route.fulfill({ json: { jellyseerrConfigured: false, ...links } }))
  await page.route('**/jf/**', route => route.fulfill({ status: 404 }))
  await page.route('**/Users/AuthenticateByName', route => route.fulfill({
    json: { AccessToken: 'fixture-token', User: { Id: 'viewer', Name: 'Viewer' } },
  }))
  await page.goto('/settings')
}

async function signIn(page: Page) {
  await page.getByLabel('Email or username').fill('viewer')
  await page.getByLabel('Password', { exact: true }).fill('fixture')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
}

test('configured links appear on sign-in and in Settings', async ({ page }) => {
  await open(page, {
    inviteUrl: 'https://join.example/join',
    appServerUrl: 'https://media.example',
    classicUrl: 'https://classic.example/web',
  })
  await expect(page.getByRole('link', { name: 'I have an invite code' })).toHaveAttribute('href', '/invite')
  await signIn(page)
  // Once as the server in Account, once in the setup steps.
  await expect(page.getByText('https://media.example', { exact: true })).toHaveCount(2)
  await expect(page.getByRole('link', { name: 'Open Jellyfin' })).toHaveAttribute('href', 'https://classic.example/web')
})

test('links that are not configured stay hidden', async ({ page }) => {
  await open(page, {})
  await expect(page.getByText('Forgot password?')).toBeVisible()
  await expect(page.getByText('I have an invite code')).toHaveCount(0)
  await signIn(page)
  await expect(page.getByText('Watch on your TV or phone')).toHaveCount(0)
  await expect(page.getByText('Open Jellyfin')).toHaveCount(0)
})

test('changing a password checks the new one, reports a wrong current one, then saves', async ({ page }) => {
  await open(page, {})
  await signIn(page)
  const bodies: unknown[] = []
  await page.route('**/Users/Password*', route => {
    const request = route.request()
    expect(request.method()).toBe('POST')
    // Jellyfin asks an administrator for the current password only when their own ID is named.
    expect(new URL(request.url()).searchParams.get('userId')).toBe('viewer')
    expect(request.headers().authorization).toContain('Token="fixture-token"')
    bodies.push(request.postDataJSON())
    return route.fulfill({ status: bodies.length === 1 ? 403 : 204 })
  })
  await page.getByRole('button', { name: 'Change password' }).click()
  await page.getByLabel('Current password', { exact: true }).fill('old-password')
  await page.getByLabel('New password', { exact: true }).fill('new-password')
  await page.getByLabel('New password again', { exact: true }).fill('different')
  await page.getByRole('button', { name: 'Show current password' }).click()
  await expect(page.getByLabel('Current password', { exact: true })).toHaveAttribute('type', 'text')
  await expect(page.getByLabel('New password', { exact: true })).toHaveAttribute('type', 'password')
  await page.getByRole('button', { name: 'Hide current password' }).click()
  const save = page.getByRole('button', { name: 'Save password' })
  await save.click()
  await expect(page.getByRole('alert')).toHaveText('The new passwords do not match.')
  expect(bodies).toHaveLength(0)
  await page.getByLabel('New password again', { exact: true }).fill('new-password')
  await save.click()
  await expect(page.getByRole('alert')).toHaveText('Your current password is not right.')
  await save.click()
  await expect(page.getByText('Password changed.', { exact: false })).toBeVisible()
  expect(bodies[1]).toEqual({ CurrentPw: 'old-password', NewPw: 'new-password', ResetPassword: false })
})

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page.getByLabel('Email or username')).toBeVisible()
}

test('signing out closes the authenticated view in a second tab', async ({ page, context }) => {
  await open(page, {})
  await signIn(page)
  const other = await context.newPage()
  await open(other, {})
  await expect(other.getByRole('heading', { name: 'Settings' })).toBeVisible()
  await other.evaluate(() => sessionStorage.setItem('liteflix.playQueue', 'private'))
  await signOut(page)
  await expect(other.getByLabel('Email or username')).toBeVisible()
  await expect(other.getByRole('heading', { name: 'Settings' })).toHaveCount(0)
  expect(await other.evaluate(() => sessionStorage.getItem('liteflix.playQueue'))).toBeNull()
})

test('blocked storage still allows sign-in and sign-out', async ({ page }) => {
  await page.addInitScript(() => {
    for (const key of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, key, { get() { throw new DOMException('Blocked', 'SecurityError') } })
    }
  })
  await open(page, {})
  await signIn(page)
  await signOut(page)
})

test('first settings sync preserves other preferences on a successful read', async ({ page }) => {
  await open(page, {})
  await page.route('**/DisplayPreferences/**', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 204 })
    : route.fulfill({ json: { CustomPrefs: { unrelated: 'keep' } } }))
  const write = page.waitForRequest(req =>
    req.url().includes('/DisplayPreferences/') && req.method() === 'POST')
  await signIn(page)
  const prefs = (await write).postDataJSON().CustomPrefs
  expect(prefs.unrelated).toBe('keep')
  expect(Object.keys(prefs).length).toBeGreaterThan(1)
})

for (const failure of ['initial pull', 'read before write']) {
  test(`settings never overwrite preferences after a failed ${failure}`, async ({ page }) => {
    await open(page, {})
    let reads = 0
    let writes = 0
    await page.route('**/DisplayPreferences/**', route => {
      if (route.request().method() === 'POST') {
        writes++
        return route.fulfill({ status: 204 })
      }
      reads++
      return reads === (failure === 'initial pull' ? 1 : 2)
        ? route.fulfill({ status: 503 })
        : route.fulfill({ json: { CustomPrefs: { unrelated: 'keep' } } })
    })
    await signIn(page)
    await expect.poll(() => reads).toBeGreaterThan(0)
    // Allow the 1.5 second settings debounce to fire.
    await page.waitForTimeout(2000)
    expect(reads).toBe(failure === 'initial pull' ? 1 : 2)
    expect(writes).toBe(0)
  })
}

test('a new search shows matches outside the previously selected library', async ({ page }) => {
  await open(page, {})
  await page.route('**/UserViews*', route => route.fulfill({ json: { Items: [
    { Id: 'a', Name: 'First', CollectionType: 'movies' },
    { Id: 'b', Name: 'Second', CollectionType: 'movies' },
  ] } }))
  await page.route('**/Items?*', route => {
    const params = new URL(route.request().url()).searchParams
    const id = params.get('parentId')
    const hit = params.get('searchTerm') === (id === 'a' ? 'one' : 'two')
    return route.fulfill({ json: { Items: hit ? [{ Id: id, Name: 'Match', Type: 'Movie' }] : [] } })
  })
  await signIn(page)
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const input = page.getByPlaceholder('Titles, people, genres')
  await input.fill('one')
  await page.getByRole('button', { name: 'First · 1' }).click()
  await input.fill('two')
  await expect(page.getByRole('heading', { name: 'Second' })).toBeVisible()
})
