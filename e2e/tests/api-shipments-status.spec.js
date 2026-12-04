const { test, expect } = require('../fixtures');
const { apiSteps, apiToken, bearer, createShipment } = require('../helpers');

test.fail('API shipment status: forward-only advance and cancel only while created', async ({ request, services, step: rawStep }) => {
  const step = apiSteps(rawStep);
  const token = await apiToken(request, services);
  const headers = bearer(token);
  const url = (p) => services.api + p;

  await step('Cancel a created shipment, then cancel again is 409 cannot_cancel', async () => {
    const s = await createShipment(request, services, token);
    const r = await request.post(url(`/shipments/${s.id}/cancel`), { headers });
    expect(r.status()).toBe(200);
    expect((await r.json()).shipment.status).toBe('cancelled');
    const again = await request.post(url(`/shipments/${s.id}/cancel`), { headers });
    expect.soft(again.status()).toBe(409);
    expect.soft((await again.json()).error).toBe('cannot_cancel');
  });
  await step('Advance moves forward only: created → picked_up → in_transit → delivered, then 409', async () => {
    const s = await createShipment(request, services, token);
    for (const expected of ['picked_up', 'in_transit', 'delivered']) {
      const r = await request.post(url(`/shipments/${s.id}/advance`), { headers });
      expect(r.status()).toBe(200);
      expect((await r.json()).shipment.status).toBe(expected);
    }
    expect.soft((await request.post(url(`/shipments/${s.id}/advance`), { headers })).status()).toBe(409);
  });
  await step('A picked-up shipment cannot be cancelled: 409 cannot_cancel', async () => {
    const s = await createShipment(request, services, token);
    expect((await request.post(url(`/shipments/${s.id}/advance`), { headers })).status()).toBe(200);
    const r = await request.post(url(`/shipments/${s.id}/cancel`), { headers });
    expect.soft(r.status()).toBe(409);
    expect.soft((await r.json()).error).toBe('cannot_cancel');
  });
  await step('Unknown shipment is 404 for cancel and advance', async () => {
    expect.soft((await request.post(url('/shipments/999999999/cancel'), { headers })).status()).toBe(404);
    expect.soft((await request.post(url('/shipments/999999999/advance'), { headers })).status()).toBe(404);
  });
  step.verify();
});
