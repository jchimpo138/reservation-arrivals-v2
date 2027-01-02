import { type APIRequestContext, expect, type Locator, type Page, test } from '@playwright/test';
import { signIn } from './sign-in';
import { environment as emulator } from '../src/environments/environment.emulator';

// The tests run at the same time, so each one changes a trip that no other test uses
const TRIP_TO_CONFIRM = '/trips/904295';
const TRIP_WITH_LOST_REPLY = '/trips/906317';
const GUEST_WITHOUT_FLIGHT = 'Naomi Adeyemi';
const GUEST_TO_DISABLE = 'Dominic Fairley';
const TWO_LEGS_OF_ONE_GUEST = ['904432', '906454']; // The admin's own, which have no flight yet

const heading = (page: Page, name: string) => page.getByRole('heading', { name });
const menu = (page: Page) => page.getByRole('navigation', { name: 'Main' }).locator('.nav-item');

const rightEdge = async (element: Locator) => {
  const { x, width } = (await element.boundingBox())!;
  return x + width;
};

const review = (page: Page) => page.getByRole('dialog', { name: 'Review Your Flight Details' });

async function enterFlight(page: Page, flightNumber: string): Promise<void> {
  await page.getByRole('combobox', { name: 'Airline' }).fill('Delta');
  await page.getByRole('option', { name: 'Delta Air Lines' }).click();
  const flightNumberField = page.getByRole('textbox', { name: 'Flight Number' });
  await expect(flightNumberField).toHaveValue('DL'); // The chosen airline's code
  await flightNumberField.click();
  await flightNumberField.pressSequentially(flightNumber); // Ends up behind that code
  await page.getByLabel('Arrival Time').fill('14:35');
  await page.getByRole('button', { name: 'Submit Flight Details' }).click();
  await expect(review(page)).toBeVisible();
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

  // A press as long as a person's counts, although leaving the empty field shows an error meanwhile
  await page.getByRole('combobox', { name: 'Airline' }).focus();
  await page.getByRole('button', { name: 'Submit Flight Details' }).click({ delay: 150 });
  await expect(page.getByTestId('form-error-summary')).toBeVisible();

  await enterFlight(page, 'DL1482');
  await expect(review(page).getByRole('definition')).toHaveText([
    'Delta Air Lines',
    'DL1482',
    /^\w{3} \d{1,2}, \d{4}$/,
    /^2:35\sPM$/,
    /^\d$/,
  ]);
  await page.keyboard.press('Enter'); // No button has focus yet, so this sends nothing
  await review(page).getByRole('button', { name: 'Go Back and Edit' }).click();
  const submitButton = page.getByRole('button', { name: 'Submit Flight Details' });
  await expect(submitButton).toBeFocused();

  // The second click of a double-click sends nothing either, wherever it lands
  await submitButton.dblclick();
  await expect(review(page)).toBeVisible();
  await review(page).getByRole('button', { name: 'Confirm and Submit' }).click();
  await expect(page.getByTestId('flight-confirmation')).toContainText('Flight details confirmed');
  await expect(page.getByText(/^FLT-/)).toBeVisible();

  // The confetti reaches past the card, but doesn't make the page scroll sideways
  await expect(page.locator('app-confetti')).toBeAttached();
  for (const width of [1200, 1024]) {
    await page.setViewportSize({ width, height: 720 });
    expect(await page.evaluate(() => (scrollTo(500, 0), scrollX)), `${width} px`).toBe(0);
  }

  await menu(page).getByText('My Flights').click();
  const card = page.getByRole('article').filter({ hasText: 'Grand Sirenis Punta Cana Resort' });
  await expect(card).toContainText('DL1482');
});

test('never calls a lost reply confirmed, and keeps what the guest typed', async ({ page }) => {
  await signIn(page, 'traveler@example.com');
  await page.goto(TRIP_WITH_LOST_REPLY);
  await enterFlight(page, 'ZZ9999');
  await review(page).getByRole('button', { name: 'Confirm and Submit' }).click();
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
  const createLink = page.getByRole('button', { name: `Create Link for ${GUEST_WITHOUT_FLIGHT}` });
  await expect(createLink).toBeVisible();
  // The buttons are never cut off, although the table is wider than some windows
  for (const width of [390, 1024, 768]) {
    await page.setViewportSize({ width, height: 800 });
    const table = page.getByRole('region', { name: 'Reservations' });
    expect(await rightEdge(createLink)).toBeLessThan(await rightEdge(table));
  }
  // Their column covers others, but moves off a header that gets keyboard focus
  const statusHeader = page.getByRole('button', { name: 'Status', exact: true });
  await page.getByRole('button', { name: 'Guests', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(statusHeader).toBeFocused();
  const actions = await page.getByRole('columnheader', { name: 'Actions' }).boundingBox();
  expect(await rightEdge(statusHeader)).toBeLessThanOrEqual(actions!.x);
  await createLink.click();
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

test('shows only the trip of a magic link, and follows the guest to their next link', async ({
  page,
  browser,
}) => {
  await signIn(page, 'admin@example.com');
  await expect(page.getByRole('article')).toHaveCount(6);
  await page.goto('/admin');
  const links: string[] = [];
  for (const legID of TWO_LEGS_OF_ONE_GUEST) {
    await page
      .getByRole('button', { name: new RegExp(`^Create Link for .*, leg ${legID}$`) })
      .click();
    links.push(await page.getByRole('textbox', { name: 'Magic link' }).inputValue());
    await page.getByRole('button', { name: 'Close' }).click();
  }

  const context = await browser.newContext();
  const guest = await context.newPage();
  const cards = (tab: Page) => tab.locator('article.trip-card');
  const expectOnlyTrip = async (tab: Page, legID: string) => {
    await expect(cards(tab)).toHaveCount(1);
    await expect(cards(tab)).toHaveAttribute('data-leg-id', legID);
    await expect(tab.getByText('only shows the trip it was made for')).toBeVisible();
  };
  const [first, second] = TWO_LEGS_OF_ONE_GUEST;
  await guest.goto(links[0]);
  await expect(heading(guest, 'Submit Flight Arrival Details')).toBeVisible();
  await menu(guest).getByText('My Flights').click();
  await expectOnlyTrip(guest, first);

  // The next link in the same tab, while the site still has the first one's login
  await guest.goto(links[1]);
  await expect(guest).toHaveURL(new RegExp(`/trips/${second}$`));
  await expect(heading(guest, 'Submit Flight Arrival Details')).toBeVisible();
  await menu(guest).getByText('My Flights').click();
  await expectOnlyTrip(guest, second);

  // And in another tab. This one follows, and nobody is signed out
  const otherTab = await context.newPage();
  await otherTab.goto(links[0]);
  await expect(heading(otherTab, 'Submit Flight Arrival Details')).toBeVisible();
  await expectOnlyTrip(guest, first);
  await otherTab.reload();
  await expect(heading(otherTab, 'Submit Flight Arrival Details')).toBeVisible();
  await context.close();
});

const AUTH_EMULATOR = `http://${emulator.emulatorHost}:${emulator.emulatorPorts.auth}`;
const openPasswordForm = (page: Page) =>
  page.getByText('Sign in or create an account with email').click();

async function enterLogin(page: Page, email: string, password: string): Promise<void> {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
}

async function signInWithPassword(page: Page, email: string, password: string): Promise<void> {
  await enterLogin(page, email, password);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
}

/** The last email that Firebase would have sent to an address. */
async function readEmail(request: APIRequestContext, address: string) {
  const sent = await request.get(
    `${AUTH_EMULATOR}/emulator/v1/projects/${emulator.firebase.projectId}/oobCodes`,
  );
  const { oobCodes } = (await sent.json()) as {
    oobCodes: { email: string; requestType: string; oobLink: string }[];
  };
  return oobCodes.filter(({ email }) => email === address).at(-1);
}

test('creates an account without Google, which opens once its address is confirmed', async ({
  page,
  request,
}) => {
  const login = ['no.google@example.com', 'chosen by the guest'] as const;
  await page.goto('/login');
  const opener = page.getByText('Sign in or create an account with email');
  const animationsEnd = () =>
    page.evaluate(() =>
      Promise.allSettled(document.getAnimations().map((animation) => animation.finished)),
    );
  await expect(opener).toBeVisible();
  await animationsEnd();
  const place = await opener.boundingBox();
  await openPasswordForm(page);
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await animationsEnd();
  expect(await opener.boundingBox()).toEqual(place); // The form opens below it, and nothing jumps

  // The second click of a double-click lands on the next step, and does nothing there
  await page.getByRole('button', { name: 'Create an Account' }).dblclick();
  await expect(heading(page, 'Create your account')).toBeVisible();
  await page.getByRole('button', { name: 'Back to Sign In' }).dblclick();
  await expect(heading(page, 'Create your account')).toBeHidden();
  await expect(page.getByRole('alert')).toBeHidden();
  await page.getByRole('button', { name: 'Create an Account' }).click();
  await expect(page.getByLabel('Email', { exact: true })).toBeFocused();
  await enterLogin(page, ...login);
  await page.getByRole('button', { name: 'Create Account' }).click();
  await expect(page.getByRole('status')).toContainText(`We sent a link to ${login[0]}.`);

  // Too soon. The form still has the password, and sends the email again
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Please confirm your email address first.');
  await expect(page.getByRole('button', { name: 'Sign Out', exact: true })).toBeHidden();
  const firstEmail = await readEmail(request, login[0]);
  await page.getByRole('button', { name: 'Send the Link Again' }).click();
  await expect(page.getByRole('status')).toContainText(`We sent a link to ${login[0]}.`);
  const secondEmail = await readEmail(request, login[0]);
  expect(secondEmail?.requestType).toBe('VERIFY_EMAIL'); // Nothing about resetting a password
  expect(secondEmail).not.toEqual(firstEmail);

  // Firebase brings them back to the open form
  await page.goto(secondEmail!.oobLink);
  await expect(page).toHaveURL(/\/login\?with=password$/);
  await signInWithPassword(page, ...login);
  await expect(heading(page, 'Action Needed')).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(menu(page)).toHaveText(['My Flights']);
  await page.reload();
  await expect(page.getByRole('article')).toHaveCount(1);
});

test('tells a guest who has an account already, and lets only its owner choose a new password', async ({
  page,
  request,
}) => {
  const email = 'forgetful@example.com';
  const askForLink = async (address: string) => {
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await page.getByLabel('Email', { exact: true }).fill(address);
    await page.getByRole('button', { name: 'Email Me a Link' }).click();
    await expect(page.getByRole('status')).toContainText(`If there is an account for ${address}`);
  };

  // Someone else registered the address first. They don't get in, as it was never confirmed
  await request.post(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=any`, {
    data: { email, password: 'not the guest' },
  });
  await page.goto('/login');
  await openPasswordForm(page);
  await signInWithPassword(page, email, 'not the guest');
  await expect(page.getByRole('alert')).toContainText('Please confirm your email address first.');

  // The owner can't create it again, and gets no email about that
  await page.getByRole('button', { name: 'Create an Account' }).click();
  await enterLogin(page, email, 'not their password yet');
  await page.getByRole('button', { name: 'Create Account' }).click();
  await expect(page.getByRole('alert')).toContainText('You already have an account');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
  expect(await readEmail(request, email)).toBeUndefined();

  // Asking for a new password doesn't say who has an account
  await askForLink('nobody@example.com');
  expect(await readEmail(request, 'nobody@example.com')).toBeUndefined();
  await askForLink(email);
  const link = await readEmail(request, email);
  expect(link?.requestType).toBe('PASSWORD_RESET');

  await page.goto(`${link!.oobLink}&newPassword=chosen-by-the-owner`);
  await expect(page).toHaveURL(/\/login\?with=password$/);
  await signInWithPassword(page, email, 'not the guest');
  await expect(page.getByRole('alert')).toContainText("don't match");
  await signInWithPassword(page, email, 'chosen-by-the-owner');
  await expect(heading(page, 'Action Needed')).toBeVisible();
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
