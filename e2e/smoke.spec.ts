import { expect, type Page, test } from '@playwright/test';
import { signIn } from './sign-in';

// The tests run at the same time, so each one changes a trip that no other test uses
const TRIP_TO_CONFIRM = '/trips/904295';
const TRIP_WITH_LOST_REPLY = '/trips/906317';
const GUEST_WITHOUT_FLIGHT = 'Naomi Adeyemi';
const GUEST_TO_DISABLE = 'Dominic Fairley';

const heading = (page: Page, name: string) => page.getByRole('heading', { name });
const menu = (page: Page) => page.getByRole('navigation', { name: 'Main' }).locator('.nav-item');

async function sendFlight(page: Page, flightNumber: string): Promise<void> {
  await page.getByRole('combobox', { name: 'Airline' }).fill('Delta');
  await page.getByRole('option', { name: 'Delta Air Lines' }).click();
  const flightNumberField = page.getByRole('textbox', { name: 'Flight Number' });
  await expect(flightNumberField).toHaveValue('DL'); // The chosen airline's code
  await flightNumberField.click();
  await flightNumberField.pressSequentially(flightNumber); // Ends up behind that code
  await page.getByLabel('Arrival Time').fill('14:35');
  await page.getByRole('button', { name: 'Submit Flight Details' }).click();
}

test('asks visitors to sign in, and remembers that they picked dark mode', async ({ page }) => {
  for (const path of ['/admin', '/trips']) {
    await page.goto(path);
    await expect(heading(page, 'Submit your arrival flight details')).toBeVisible();
  }
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
});

test('confirms a flight, and shows it under My Flights', async ({ page }) => {
  await signIn(page, 'traveler@example.com');
  await page.goto(TRIP_TO_CONFIRM);
  await sendFlight(page, 'DL1482');
  await expect(page.getByTestId('flight-confirmation')).toContainText('Flight details confirmed');
  await expect(page.getByText(/^FLT-/)).toBeVisible();

  await menu(page).getByText('My Flights').click();
  const card = page.getByRole('article').filter({ hasText: 'Grand Sirenis Punta Cana Resort' });
  await expect(card).toContainText('DL1482');
});

test('never calls a lost reply confirmed, and keeps what the guest typed', async ({ page }) => {
  await signIn(page, 'traveler@example.com');
  await page.goto(TRIP_WITH_LOST_REPLY);
  await sendFlight(page, 'ZZ9999');
  await expect(page.getByText("We tried twice, but couldn't confirm")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send Again' })).toBeEnabled();
  await expect(page.getByRole('textbox', { name: 'Flight Number' })).toHaveValue('ZZ9999');
  await expect(page.getByTestId('flight-confirmation')).toHaveCount(0);
});

test("opens a guest's trip with the magic link that an admin created, until it is cancelled", async ({
  page,
  browser,
}) => {
  await signIn(page, 'admin@example.com');
  await page.goto('/admin');
  await page.getByRole('button', { name: `Create Link for ${GUEST_WITHOUT_FLIGHT}` }).click();
  const link = await page.getByRole('textbox', { name: 'Magic link' }).inputValue();

  const guest = await browser.newPage();
  await guest.goto(link);
  await expect(guest.getByText(GUEST_WITHOUT_FLIGHT)).toBeVisible();
  await expect(heading(guest, 'Submit Flight Arrival Details')).toBeVisible();
  await expect(menu(guest)).toHaveText(['My Flights']);

  // Cancelling the link signs out whoever opened it, and nobody can open it again
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: `Cancel Links for ${GUEST_WITHOUT_FLIGHT}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel Links' }).click();
  await expect(page.getByText('The links are cancelled.')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('region', { name: 'Reservations' })).toBeFocused();
  await guest.reload();
  await expect(heading(guest, 'Submit your arrival flight details')).toBeVisible();
  await guest.goto(link);
  await expect(heading(guest, 'Link unavailable')).toBeVisible();
  await guest.close();
});

test('shuts out an account that an admin disabled, until it is enabled again', async ({
  page,
  browser,
}) => {
  await signIn(page, 'admin@example.com');
  await page.goto('/admin');
  await page.getByRole('button', { name: `Create Link for ${GUEST_TO_DISABLE}` }).click();
  const link = await page.getByRole('textbox', { name: 'Magic link' }).inputValue();
  await page.getByRole('button', { name: 'Close' }).click();
  const guest = await browser.newPage();
  await guest.goto(link);
  await expect(heading(guest, 'Submit Flight Arrival Details')).toBeVisible();

  const change = async (action: string, result: string) => {
    const button = page.getByRole('button', { name: `${action} of ${GUEST_TO_DISABLE}` });
    await button.click();
    await page.getByRole('dialog').getByRole('button', { name: action }).click();
    await expect(page.getByText(result)).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();
  };
  await change('Disable Account', 'The account is disabled.');
  const row = page.getByRole('row').filter({ hasText: GUEST_TO_DISABLE });
  await expect(row).toContainText('Account Disabled');
  await expect(row.getByRole('button', { name: 'Enable Account' })).toBeFocused();
  await guest.reload();
  await expect(heading(guest, 'Submit your arrival flight details')).toBeVisible();
  await guest.goto(link);
  await expect(heading(guest, 'Link unavailable')).toBeVisible();

  await change('Enable Account', 'The account is enabled.');
  await guest.goto('/login');
  await guest.goto(link);
  await expect(heading(guest, 'Submit Flight Arrival Details')).toBeVisible();
  await guest.close();
});

test('keeps guests out of the resort and admin pages', async ({ page }) => {
  await signIn(page, 'traveler@example.com');
  await expect(menu(page)).toHaveText(['My Flights']);
  await page.goto('/resorts/villa-del-palmar-cabo');
  await expect(heading(page, 'No resort access')).toBeVisible();
  await page.goto('/admin');
  await expect(heading(page, 'No admin access')).toBeVisible();
});

test('takes resort staff straight to their own resort, and lets them open no other page', async ({
  page,
}) => {
  await signIn(page, 'resort@example.com');
  await expect(heading(page, 'Villa Del Palmar Cabo')).toBeVisible();
  await expect(menu(page)).toHaveText(['Resort Arrivals']);
  await page.goto('/resorts/tryp-dubai');
  await expect(heading(page, 'No resort access')).toBeVisible();
  await page.goto('/admin');
  await expect(heading(page, 'No admin access')).toBeVisible();
});
