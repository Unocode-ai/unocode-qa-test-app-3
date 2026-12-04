const { test, expect } = require('../fixtures');
const { uniq } = require('../helpers');

test.fail('Operator books a shipment and sees its quoted price at the top of the list', async ({ page, step, login }) => {
  const reference = uniq('WEB');
  await step('Sign in', async () => {
    await login();
    await expect(page.getByRole('heading', { name: 'Shipments' })).toBeVisible();
  });
  await step('Fill in the booking form (zone B, 10 kg)', async () => {
    await page.getByLabel('Reference').fill(reference);
    await page.getByLabel('Recipient').fill('Ada Lovelace');
    await page.getByLabel('Zone').selectOption('B');
    await page.getByLabel('Weight (kg)').fill('10');
  });
  await step('Book it: the quoted price is shown', async () => {
    await page.getByRole('button', { name: 'Book shipment' }).click();
    // (8 + 12) * 1.12 fuel surcharge
    await expect(page.getByRole('status').filter({ hasText: 'Booked' })).toHaveText(`Booked ${reference} for $22.40`);
  });
  await step('The new shipment is the first row of the list, as Created', async () => {
    const first = page.getByRole('row').nth(1);
    await expect(first).toContainText(reference);
    await expect(first).toContainText('Ada Lovelace');
    await expect(first).toContainText('$22.40');
    await expect(first).toContainText('Created');
  });
});
