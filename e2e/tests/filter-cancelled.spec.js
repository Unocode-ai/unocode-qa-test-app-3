const { test, expect } = require('../fixtures');
const { uniq } = require('../helpers');

test.fail('The Cancelled status filter shows only cancelled shipments', async ({ page, step, login }) => {
  const cancelled = uniq('FLC');
  const kept = uniq('FLK');
  await step('Sign in and book two shipments', async () => {
    await login();
    for (const ref of [cancelled, kept]) {
      await page.getByLabel('Reference').fill(ref);
      await page.getByLabel('Recipient').fill('Filter Test');
      await page.getByLabel('Weight (kg)').fill('1.5');
      await page.getByRole('button', { name: 'Book shipment' }).click();
      await expect(page.getByText(`Booked ${ref}`)).toBeVisible({ timeout: 15000 });
    }
  });
  await step('Cancel the first one', async () => {
    await page.getByRole('button', { name: `Cancel ${cancelled}` }).click();
    await expect(page.getByText(`${cancelled} cancelled`)).toBeVisible({ timeout: 15000 });
  });
  await step('Filter by Cancelled', async () => {
    await page.getByLabel('Status').selectOption({ label: 'Cancelled' });
    await expect(page.getByRole('row', { name: new RegExp(cancelled) })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('row', { name: new RegExp(kept) })).toBeHidden();
    for (const cell of await page.locator('tbody .badge').allTextContents()) expect(cell).toBe('Cancelled');
  });
  await step('Filter by Created hides the cancelled one', async () => {
    await page.getByLabel('Status').selectOption({ label: 'Created' });
    await expect(page.getByRole('row', { name: new RegExp(kept) })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('row', { name: new RegExp(cancelled) })).toBeHidden();
  });
});
