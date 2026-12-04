const { test, expect } = require('../fixtures');

test.fail('Signed-out visitors see only the sign-in form, not the shipment list or booking form', async ({ page, step }) => {
  await step('Open the app without signing in', async () => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  });
  await step('Shipment list and booking form are not shown', async () => {
    await expect(page.getByRole('heading', { name: 'Shipments' })).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Book a shipment' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Book shipment' })).toBeHidden();
  });
});
