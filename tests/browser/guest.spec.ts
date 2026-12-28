import { expect, test, type Page } from '@playwright/test'

async function guest(page: Page, inviteUrl = 'https://join.example/join') {
  await page.route('**/__liteflix/config', route => route.fulfill({
    json: { inviteUrl, appServerUrl: 'https://media.example', jellyseerrConfigured: false },
  }))
  await page.route('**/jf/**', route => route.fulfill({ status: 404 }))
  await page.route('**/Users/AuthenticateByName', route => route.fulfill({
    json: { AccessToken: 'fixture-token', User: { Id: 'viewer', Name: 'Viewer' } },
  }))
}

async function login(page: Page) {
  await page.getByLabel('Email or username').fill('viewer')
  await page.getByLabel('Password', { exact: true }).fill('fixture')
  await page.getByRole('button', { name: 'Sign in' }).click()
}

test('phone sign-in has a black backdrop, a reversible eye and a keyboard warning', async ({ page }) => {
  await guest(page)
  await page.setViewportSize({ width: 320, height: 680 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/login')
  await expect(page.locator('.lf-login')).toHaveCSS('background-color', 'rgb(0, 0, 0)')
  await expect(page.locator('.lf-login')).toHaveCSS('background-image', 'none')
  const password = page.getByLabel('Password', { exact: true })
  await password.fill('fixture')
  const eye = page.getByRole('button', { name: 'Show password' })
  await expect(eye.locator('svg')).toBeVisible()
  await eye.click()
  await expect(password).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: 'Hide password' }).click()
  await expect(password).toHaveAttribute('type', 'password')
  await expect(password).toHaveValue('fixture')
  await password.focus()
  const warning = page.getByText(/Caps Lock is on/)
  await password.dispatchEvent('keydown', { key: 'A', modifierCapsLock: true })
  await expect(warning).toBeVisible()
  await password.dispatchEvent('keyup', { key: 'CapsLock', modifierCapsLock: false })
  await expect(warning).toHaveCount(0)
  await password.dispatchEvent('keydown', { key: 'B', modifierCapsLock: true })
  await password.blur()
  await expect(warning).toHaveCount(0)
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(230, 231, 233)')
})

test('only the configured invitation service receives the code after acceptance', async ({ page }) => {
  await guest(page)
  await page.goto('/invite/Ab_12-x?next=https://other.example')
  const accept = page.getByRole('link', { name: 'Accept invitation' })
  await expect(accept).toHaveAttribute('href', 'https://join.example/join?code=Ab_12-x')
  await expect(accept).toHaveAttribute('referrerpolicy', 'no-referrer')
  await page.getByRole('link', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await page.getByRole('link', { name: 'I have an invite code' }).click()
  await expect(page.getByRole('link', { name: 'Enter invite code' })).toHaveAttribute('href', 'https://join.example/join')
})

test('invalid paths and missing invitation service never grant access', async ({ page }) => {
  await guest(page, '')
  await page.goto('/invite/abc')
  await expect(page.getByText(/Invitations are unavailable/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Accept invitation' })).toHaveCount(0)
  await guest(page)
  await page.goto('/invite/abc%2Fdef')
  await expect(page.getByRole('link', { name: 'Enter invite code' })).toHaveAttribute('href', 'https://join.example/join')
})

test('account deep link requires sign-in and reuses device and password settings', async ({ page }) => {
  await guest(page)
  await page.goto('/account')
  await expect(page.getByText('Watch on your TV or phone')).toHaveCount(0)
  await login(page)
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByText('Watch on your TV or phone')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Change password' })).toBeVisible()
})

test('first sign-in goes home with optional setup, still available after dismissal', async ({ page }) => {
  await guest(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/login')
  await login(page)
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('link', { name: 'Set up your TV or phone' })).toHaveAttribute('href', '/account')
  await page.getByRole('button', { name: 'Dismiss welcome' }).click()
  await expect(page.getByText('Welcome to Liteflix')).toHaveCount(0)
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Set up another device' }).click()
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByText('Watch on your TV or phone')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('liteflix.welcomeDismissed'))).toBe('1')
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await page.goto('/login')
  await login(page)
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByText('Welcome to Liteflix')).toHaveCount(0)
})
