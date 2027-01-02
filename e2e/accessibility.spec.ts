import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { signIn } from './sign-in';

const AXE_OPTIONS = {
  runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
  rules: { 'target-size': { enabled: true } }, // Off by default
};

/** Checks the page with this heading at desktop and phone size. A problem doesn't end the test. */
async function check(page: Page, heading: string): Promise<void> {
  await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    // Text that is still fading in would count as too faint
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations().map((animation) => animation.finished)),
    );
    const axe = new AxeBuilder({ page }).options(AXE_OPTIONS);
    // Without opening another tab for every check. That is only needed for frames of other sites
    const { violations } = await axe.setLegacyMode().analyze();
    const problems = violations.map(({ id, nodes }) => `${id}: ${nodes.map((n) => n.html)}`);
    expect.soft(problems, `"${heading}" at ${width} px`).toEqual([]);
  }
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`in ${colorScheme} mode`, () => {
    test.use({ colorScheme });

    test('axe finds no problems on any page', async ({ page }) => {
      await page.goto('/magic-link#unknown');
      await check(page, 'Link unavailable');
      await page.goto('/login');
      await page.getByText('Sign in or create an account with email').click();
      for (const [step, button] of [
        ['Create an Account', 'Create Account'],
        ['Forgot password?', 'Email Me a Link'],
      ]) {
        await page.getByRole('button', { name: step }).click();
        await page.getByRole('button', { name: button }).click();
        await expect(page.getByRole('alert')).toBeVisible();
        await check(
          page,
          step === 'Forgot password?' ? 'Forgot your password?' : 'Create your account',
        );
        await page.getByRole('button', { name: 'Back to Sign In' }).click();
      }
      await check(page, 'Submit your arrival flight details');

      await signIn(page, 'notrips@example.com');
      await check(page, 'No Upcoming Trips');
      await page.getByRole('button', { name: 'Sign Out', exact: true }).click();
      await page.waitForURL((url) => url.pathname === '/login'); // Reloading sooner can undo it

      await signIn(page, 'admin@example.com');
      await check(page, 'Action Needed');
      const confirmedTrip = page.getByRole('link', { name: 'Edit Flight Info' });
      const confirmedPath = (await confirmedTrip.getAttribute('href')) ?? '';

      await page.getByRole('link', { name: 'Submit Flight Details' }).first().click();
      await page.getByRole('button', { name: 'Submit Flight Details' }).click();
      await expect(page.getByTestId('form-error-summary')).toBeVisible();
      await check(page, 'Submit Flight Arrival Details');
      await page.getByRole('combobox', { name: 'Airline' }).fill('Delta Air Lines');
      await page.getByRole('textbox', { name: 'Flight Number' }).fill('DL1482');
      await page.getByLabel('Arrival Time').fill('14:35');
      await page.getByRole('button', { name: 'Submit Flight Details' }).click();
      await check(page, 'Review Your Flight Details');

      await page.goto(confirmedPath);
      await check(page, 'Your Flight Details');
      await page.goto('/resorts/villa-del-palmar-cabo');
      await check(page, 'Upcoming Pickups');
      await page.goto('/admin/activity');
      await check(page, 'Activity Log');
      await page.goto('/admin');
      await check(page, 'All Reservations');

      await page.getByRole('button', { name: 'Create Link' }).first().click();
      await expect(page.getByRole('textbox', { name: 'Magic link' })).toBeVisible();
      await check(page, 'Magic Link for');
      await page.getByRole('button', { name: 'Close' }).click();
      await page.getByRole('button', { name: 'Cancel Links' }).first().click();
      await check(page, 'Cancel Magic Links for');
      await page.getByRole('button', { name: 'Keep Links' }).click();
      await page.getByRole('button', { name: 'Disable Account' }).first().click();
      await check(page, 'Disable Account of');
    });
  });
}
