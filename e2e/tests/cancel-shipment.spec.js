const { test, expect } = require('../fixtures');
const { uniq } = require('../helpers');

test.fail('A created shipment can be cancelled from the list', async ({ page, step, login }) => {
  const reference = uniq('CAN');
  await step('Sign in and book a shipment', async () => {
    await login();
    await page.getByLabel('Reference').fill(reference);
    await page.getByLabel('Recipient').fill('Grace Hopper');
    await page.getByLabel('Weight (kg)').fill('3');
    await page.getByRole('button', { name: 'Book shipment' }).click();
    await expect(page.getByText(`Booked ${reference}`)).toBeVisible({ timeout: 15000 });
  });
  await step('The shipment is listed as Created with a Cancel button', async () => {
    const row = page.getByRole('row', { name: new RegExp(reference) });
    await expect(row).toContainText('Created', { timeout: 15000 });
    await expect(page.getByRole('button', { name: `Cancel ${reference}` })).toBeVisible();
  });
  await step('Cancel it', async () => {
    await page.getByRole('button', { name: `Cancel ${reference}` }).click();
    await expect(page.getByText(`${reference} cancelled`)).toBeVisible();
  });
  await step('The row now shows Cancelled and has no Cancel button', async () => {
    await expect(page.getByRole('row', { name: new RegExp(reference) })).toContainText('Cancelled');
    await expect(page.getByRole('button', { name: `Cancel ${reference}` })).toBeHidden();
  });
});
