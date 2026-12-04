const { test, expect } = require('../fixtures');
const { uniq } = require('../helpers');

test.fail('Booking a shipment shows its quoted price and adds it to the top of the list', async ({ page, step, login }) => {
  const reference = uniq('WEB');
  await step('Sign in', async () => {
    await login();
    await expect(page.getByRole('heading', { name: 'Book a shipment' })).toBeVisible();
  });
  await step('Fill in the booking form (zone B, 10 kg, express)', async () => {
    await page.getByLabel('Reference').fill(reference);
    await page.getByLabel('Recipient').fill('Ada Lovelace');
    await page.getByLabel('Zone').selectOption('B');
    await page.getByLabel('Weight (kg)').fill('10');
    await page.getByLabel('Express').check();
  });
  await step('Book it: the quoted price is shown', async () => {
    await page.getByRole('button', { name: 'Book shipment' }).click();
    // (8 + 12) * 1.5 = 30, plus 12% fuel = 33.60
    await expect(page.getByText(`Booked ${reference} for $33.60`)).toBeVisible({ timeout: 15000 });
  });
  await step('The new shipment is the first row of the list', async () => {
    const first = page.getByRole('row').nth(1);
    await expect(first).toContainText(reference, { timeout: 15000 });
    await expect(first).toContainText('Ada Lovelace');
    await expect(first).toContainText('10 kg');
    await expect(first).toContainText('$33.60');
    await expect(first).toContainText('Created');
  });
});
