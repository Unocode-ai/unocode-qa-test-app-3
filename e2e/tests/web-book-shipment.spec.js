const { test, expect } = require('../fixtures');
const { uniq } = require('../helpers');

test.fail('Operator books a shipment and sees the quoted price at the top of the list', async ({ page, step, login }) => {
  const ref = uniq('WEB');
  await step('Sign in', async () => {
    await login();
    await expect(page.getByRole('heading', { name: 'Shipments' })).toBeVisible();
  });
  await step('Fill the booking form (zone B, 10 kg, express)', async () => {
    await page.getByLabel('Reference').fill(ref);
    await page.getByLabel('Recipient').fill('Web Recipient');
    await page.getByLabel('Zone').selectOption('B');
    await page.getByLabel('Weight (kg)').fill('10');
    await page.getByLabel('Express').check();
  });
  await step('Book it: the quoted price is shown', async () => {
    await page.getByRole('button', { name: 'Book shipment' }).click();
    // (8 + 12) * 1.5 = 30, + 12% fuel = 33.60
    await expect(page.getByRole('status').filter({ hasText: 'Booked' })).toHaveText(`Booked ${ref} for $33.60`);
  });
  await step('The new shipment is the first row of the list, status Created', async () => {
    const first = page.getByRole('row').nth(1);
    await expect(first).toContainText(ref);
    await expect(first).toContainText('Web Recipient');
    await expect(first).toContainText('$33.60');
    await expect(first).toContainText('Created');
  });
});
