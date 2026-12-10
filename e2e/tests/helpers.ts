import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'demo-password-123';
export const USERS = {
  Admin: 'admin@demo.test', Sales: 'riya@demo.test', Accounts: 'accounts@demo.test',
  Designing: 'design@demo.test', Production: 'production@demo.test', Dispatch: 'dispatch@demo.test',
} as const;
export type Role = keyof typeof USERS;

export const MODULES: Record<Role, string[]> = {
  Admin: ['Overview', 'Leads', 'Recalled Leads', 'Follow-ups', 'Customers', 'Estimates', 'Orders', 'Designing', 'Production', 'Payments', 'Invoices', 'Dispatch', 'Masters', 'Reports', 'Leave', 'Notifications', 'Security'],
  Sales: ['Overview', 'Leads', 'Follow-ups', 'Customers', 'Estimates', 'Orders', 'Payments', 'Invoices', 'Dispatch', 'Masters', 'Reports', 'Leave', 'Notifications'],
  Accounts: ['Overview', 'Customers', 'Orders', 'Payments', 'Invoices', 'Dispatch', 'Masters', 'Notifications'],
  Designing: ['Overview', 'Designing', 'Notifications'],
  Production: ['Overview', 'Production', 'Notifications'],
  Dispatch: ['Dispatch', 'Notifications'],
};
export const slug = (m: string) => '/' + m.toLowerCase().replace(/[^a-z]+/g, '-');

/** Collect uncaught page errors and console errors; assert none at the end of a test. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 4\d\d/.test(m.text())) errors.push('console: ' + m.text()); });
  return () => expect(errors, errors.join('\n')).toEqual([]);
}

export async function signIn(page: Page, role: Role) {
  await page.goto('/');
  await page.getByLabel('Email').fill(USERS[role]);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.sidebar')).toBeVisible();
}

export const toast = (page: Page) => page.locator('#toast');
