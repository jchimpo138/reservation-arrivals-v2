import { expect, type Page } from '@playwright/test';

/** Uses the Auth emulator's account picker, which opens in a popup as Google's does. */
export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  const popupOpened = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  const popup = await popupOpened;
  await popup.waitForLoadState(); // The accounts ignore clicks until then
  await popup.getByText(email).click();
  await expect(page.getByRole('button', { name: 'Sign Out', exact: true })).toBeVisible();
  await page.waitForURL((url) => url.pathname !== '/login');
}
