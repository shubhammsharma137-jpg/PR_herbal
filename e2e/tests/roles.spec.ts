import { expect, test } from '@playwright/test';
import { MODULES, signIn, slug, watchErrors, type Role } from './helpers';

test('sign-in rejects a wrong password with a generic message', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('admin@demo.test');
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText(/incorrect|invalid/i);
});

for (const role of Object.keys(MODULES) as Role[]) {
  test(role + ': sees exactly its modules and every page renders', async ({ page }) => {
    const done = watchErrors(page);
    await signIn(page, role);
    const nav = page.getByRole('navigation', { name: 'CRM modules' });
    for (const m of MODULES[role]) {
      if (m === 'Leads') await expect(nav.locator('summary', { hasText: 'Leads' })).toBeVisible();
      else await expect(nav.getByRole('link', { name: new RegExp('^\\W*' + m.replace(/[-]/g, '\\-')) })).toBeVisible();
    }
    for (const m of ['Security', 'Masters', 'Payments', 'Production', 'Designing'].filter((x) => !MODULES[role].includes(x))) {
      await expect(nav.getByRole('link', { name: new RegExp('^\\W*' + m + '$') })).toHaveCount(0);
    }
    for (const m of MODULES[role]) {
      await page.goto(slug(m));
      if (m === 'Overview') await expect(page.getByRole('heading', { name: 'Operations overview' })).toBeVisible();
      else await expect(page.locator('.pagehead h1')).toHaveText(m);
      await expect(page.locator('.panel').first()).toBeVisible();
    }
    // A module outside the role falls back to the first permitted page.
    await page.goto('/security');
    if (role !== 'Admin') await expect(page).toHaveURL(new RegExp(slug(MODULES[role][0]!) + '$'));
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    done();
  });
}
