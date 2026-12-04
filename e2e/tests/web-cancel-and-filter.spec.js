const { test, expect } = require('../fixtures');
const { uniq } = require('../helpers');

test.fail('Operator cancels a shipment and finds it with the Cancelled filter', async ({ page, step, login }) => {
  const ref = uniq('CAN');
  await step('Sign in', async () => {
    await login();
    await expect(page.getByRole('heading', { name: 'Shipments' })).toBeVisible();
  });
  await step('Book a shipment', async () => {
    await page.getByLabel('Reference').fill(ref);
    await page.getByLabel('Recipient').fill('Cancel Recipient');
    await page.getByLabel('Weight (kg)').fill('3');
    await page.getByRole('button', { name: 'Book shipment' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Booked' })).toContainText(ref);
    await expect(page.getByRole('row', { name: new RegExp(ref) })).toContainText('Created');
  });
  await step('Cancel it while it is still Created', async () => {
    await page.getByRole('button', { name: `Cancel ${ref}` }).click();
    await expect(page.getByRole('status').filter({ hasText: 'cancelled' })).toHaveText(`${ref} cancelled`);
    await expect(page.getByRole('row', { name: new RegExp(ref) })).toContainText('Cancelled');
    await expect(page.getByRole('button', { name: `Cancel ${ref}` })).toHaveCount(0);
  });
  await step('Filter by Cancelled: the shipment is listed', async () => {
    await page.getByLabel('Status').selectOption({ label: 'Cancelled' });
    await expect(page.getByRole('row', { name: new RegExp(ref) })).toContainText('Cancelled');
  });
  await step('Filter by Created: the cancelled shipment is not listed', async () => {
    await page.getByLabel('Status').selectOption({ label: 'Created' });
    await expect(page.getByRole('row', { name: new RegExp(ref) })).toHaveCount(0);
  });
});
