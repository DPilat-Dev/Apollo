import { expect, test, type Page } from '@playwright/test'

async function open(page: Page, enabled: boolean) {
  await page.route('**/__liteflix/config', route => route.fulfill({ json: { jellyseerrConfigured: false } }))
  await page.route('**/jf/**', route => route.fulfill({ status: 404 }))
  await page.route('**/Users/AuthenticateByName', route => route.fulfill({
    json: { AccessToken: 'fixture-token', User: { Id: 'viewer', Name: 'Viewer' } },
  }))
  await page.route('**/QuickConnect/Enabled', route => route.fulfill({ json: enabled }))
  await page.goto('/connect')
  await page.getByLabel('Email or username').fill('viewer@example.com')
  await page.getByLabel('Password', { exact: true }).fill('fixture')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in a TV or app' })).toBeVisible()
}

test('a code from a TV signs that device in, after a wrong one is explained', async ({ page }) => {
  await open(page, true)
  const codes: (string | null)[] = []
  await page.route('**/QuickConnect/Authorize*', route => {
    const query = new URL(route.request().url()).searchParams
    expect(route.request().method()).toBe('POST')
    expect(query.get('userId')).toBe('viewer')
    codes.push(query.get('code'))
    return codes.length === 1 ? route.fulfill({ status: 404 }) : route.fulfill({ json: true })
  })
  const field = page.getByLabel('Code on your TV or app')
  const send = page.getByRole('button', { name: 'Sign in device' })
  await field.fill('123')
  await send.click()
  await expect(page.getByRole('alert')).toHaveText('Enter all six digits.')
  expect(codes).toHaveLength(0)
  await field.fill('111 222')
  await send.click()
  await expect(page.getByRole('alert')).toContainText('That code didn’t work')
  await field.fill('333444')
  await send.click()
  await expect(page.getByText('Done. Your device signs in by itself')).toBeVisible()
  await expect(field).toHaveValue('')
  expect(codes).toEqual(['111222', '333444'])
})

test('the page says so when the server has codes turned off', async ({ page }) => {
  await open(page, false)
  await expect(page.getByText('Signing in with a code isn’t available right now.')).toBeVisible()
  await expect(page.getByLabel('Code on your TV or app')).toHaveCount(0)
})
