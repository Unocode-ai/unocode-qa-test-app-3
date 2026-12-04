const { test, expect } = require('../fixtures');
const { uniq, apiToken, createShipment } = require('../helpers');

test.fail('Operator cancels a created shipment and finds it under the Cancelled filter', async ({ page, step, login, request, services }) => {
  let reference;
  await step('Create a shipment to cancel', async () => {
    const s = await createShipment(request, services, await apiToken(request, services), { reference: uniq('CAN'), recipient: 'Grace Hopper' });
    reference = s.reference;
  });
  await step('Sign in', async () => {
    await login();
    await expect(page.getByRole('heading', { name: 'Shipments' })).toBeVisible();
  });
  await step('Cancel the shipment', async () => {
    await page.getByRole('button', { name: `Cancel ${reference}` }).click();
    await expect(page.getByRole('status').filter({ hasText: 'cancelled' })).toHaveText(`${reference} cancelled`);
  });
  await step('Filter by Cancelled: the shipment is listed as Cancelled, only cancelled rows show', async () => {
    await page.getByLabel('Status').selectOption({ label: 'Cancelled' });
    const row = page.getByRole('row', { name: new RegExp(reference) });
    await expect(row).toContainText('Cancelled');
    await expect(row.getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('cell', { name: 'Created', exact: true })).toHaveCount(0);
  });
  await step('Filter by Created: the cancelled shipment is not listed', async () => {
    await page.getByLabel('Status').selectOption({ label: 'Created' });
    await expect(page.getByRole('row', { name: new RegExp(reference) })).toHaveCount(0);
  });
});
