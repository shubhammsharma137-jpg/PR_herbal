import { expect, test } from '@playwright/test';
import { signIn, toast, watchErrors } from './helpers';

test.describe.configure({ mode: 'serial' });

test('Sales adds a lead', async ({ page }) => {
  const done = watchErrors(page);
  await signIn(page, 'Sales');
  await page.goto('/leads');
  await page.getByRole('button', { name: 'Add lead' }).click();
  const dialog = page.locator('dialog[open]');
  await dialog.getByLabel('Customer name').fill('Playwright Buyer');
  await dialog.getByLabel('Phone').fill('9829012345');
  await dialog.getByLabel('Product requirement').fill('Amla juice 1 L, 500 bottles');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('cell', { name: /Playwright Buyer/ }).first()).toBeVisible();
  done();
});

test('Accounts verifies the pending receipt recorded by Sales', async ({ page }) => {
  const done = watchErrors(page);
  await signIn(page, 'Accounts');
  await page.goto('/payments');
  const row = page.getByRole('row', { name: /UPI-778812/ });
  await row.getByRole('button', { name: 'Verify' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Verify' }).click();
  await expect(toast(page)).toHaveText('Payment verified');
  await expect(row).toContainText('Verified');
  done();
});

test('Designing advances artwork and Production puts a job on hold with a reason', async ({ page }) => {
  const done = watchErrors(page);
  await signIn(page, 'Designing');
  await page.goto('/designing');
  await page.getByRole('button', { name: 'Label Mailed' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Update' }).click();
  await expect(page.getByRole('row', { name: /PR\/DSG\/26-27\/0001/ })).toContainText('Label Mailed');
  await page.getByRole('button', { name: 'Sign out' }).click();

  await signIn(page, 'Production');
  await page.goto('/production');
  await page.getByRole('button', { name: 'Hold' }).first().click();
  const dialog = page.locator('dialog[open]');
  await dialog.getByRole('button', { name: 'Update' }).click();
  await expect(dialog).toBeVisible(); // reason is required
  await dialog.getByLabel('Hold reason').fill('Waiting for printed cartons');
  await dialog.getByRole('button', { name: 'Update' }).click();
  await expect(page.getByText('Waiting for printed cartons')).toBeVisible();
  done();
});

test('Dispatch desk is read-only', async ({ page }) => {
  const done = watchErrors(page);
  await signIn(page, 'Dispatch');
  await expect(page.getByRole('heading', { name: 'Dispatch register' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add remark' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Record dispatch' })).toHaveCount(0);
  await expect(page.getByText('9829000003')).toHaveCount(0); // no customer phone numbers
  done();
});

test('Admin downloads a final estimate PDF and the invoice PDF', async ({ page }) => {
  const done = watchErrors(page);
  await signIn(page, 'Admin');
  await page.goto('/estimates');
  const [estimate] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF' }).first().click()]);
  expect(estimate.suggestedFilename()).toMatch(/^estimate-PR-EST-\d\d-\d\d-\d{4}\.pdf$/);
  await page.goto('/invoices');
  const [invoice] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download invoice PDF' }).first().click()]);
  expect(invoice.suggestedFilename()).toMatch(/^invoice-INV-\d\d-\d\d-\d{4}\.pdf$/);
  done();
});
