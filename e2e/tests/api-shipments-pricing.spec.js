const { test, expect } = require('../fixtures');
const { apiSteps, apiToken, bearer, createShipment } = require('../helpers');

// The pricing gRPC service has no address in this environment, so its rules are checked through the price of booked shipments.
// Fuel surcharge on the test environment is 12%.
test.fail('API shipment price follows the pricing rules (zone, weight, heavy from 20 kg, express, fuel)', async ({ request, services, step: rawStep }) => {
  const step = apiSteps(rawStep);
  const token = await apiToken(request, services);
  const price = async (o) => (await createShipment(request, services, token, o)).price;

  await step('Zone A, 10 kg: (5 + 12) + 12% fuel', async () => {
    expect.soft(await price({ zone: 'A', weightKg: 10 })).toBeCloseTo(17 * 1.12, 2);
  });
  await step('Zone C, 1 kg: (12 + 1.2) + 12% fuel', async () => {
    expect.soft(await price({ zone: 'C', weightKg: 1 })).toBeCloseTo(13.2 * 1.12, 2);
  });
  await step('19.5 kg is not heavy', async () => {
    expect.soft(await price({ zone: 'A', weightKg: 19.5 })).toBeCloseTo((5 + 23.4) * 1.12, 2);
  });
  await step('Exactly 20 kg is heavy: +$15 handling fee', async () => {
    expect.soft(await price({ zone: 'A', weightKg: 20 })).toBeCloseTo((5 + 24 + 15) * 1.12, 2);
  });
  await step('Express adds 50% before the fuel surcharge', async () => {
    expect.soft(await price({ zone: 'B', weightKg: 25, express: true })).toBeCloseTo((8 + 30 + 15) * 1.5 * 1.12, 2);
  });
  await step('70 kg is accepted, 70.1 kg is rejected', async () => {
    expect.soft(await price({ zone: 'C', weightKg: 70 })).toBeCloseTo((12 + 84 + 15) * 1.12, 2);
    const r = await request.post(services.api + '/shipments', { data: { reference: 'W-' + Date.now(), recipient: 'x', zone: 'A', weightKg: 70.1 }, headers: bearer(token) });
    expect.soft(r.status()).toBe(400);
  });
  step.verify();
});
