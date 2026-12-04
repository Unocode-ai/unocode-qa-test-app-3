const { test, expect } = require('../fixtures');

test('Operator signs in, and a wrong password is rejected', async ({ page, step, login }) => {
  await step('Open the app: sign-in form is shown', async () => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  });
  await step('Wrong password shows an error', async () => {
    await page.getByLabel('Email').fill(process.env.E2E_USERNAME);
    await page.getByLabel('Password').fill('definitely-wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  });
  await step('Sign in with the operator account', async () => {
    await login();
    await expect(page.getByRole('heading', { name: 'Shipments' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Book shipment' })).toBeVisible();
  });
  await step('Sign out returns to the sign-in form', async () => {
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  });
});
