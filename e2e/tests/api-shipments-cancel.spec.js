const { test, expect } = require('../fixtures');
const { apiToken, bearer, createShipment, apiSteps } = require('../helpers');

test.fail('API shipment status: forward-only advance, cancel only while created', async ({ request, services, step: rawStep }) => {
  const step = apiSteps(rawStep);
  const token = await apiToken(request, services);
  const headers = bearer(token);
  const post = (id, action) => request.post(`${services.api}/shipments/${id}/${action}`, { headers });

  const a = await createShipment(request, services, token);
  const b = await createShipment(request, services, token);

  await step('Cancelling a created shipment works', async () => {
    const r = await post(a.id, 'cancel');
    expect(r.status()).toBe(200);
    expect((await r.json()).shipment.status).toBe('cancelled');
  });
  await step('Cancelling again is 409 cannot_cancel', async () => {
    const r = await post(a.id, 'cancel');
    expect(r.status()).toBe(409);
    expect((await r.json()).error).toBe('cannot_cancel');
  });
  await step('Advance moves created to picked_up', async () => {
    const r = await post(b.id, 'advance');
    expect(r.status()).toBe(200);
    expect((await r.json()).shipment.status).toBe('picked_up');
  });
  await step('A picked-up shipment cannot be cancelled', async () => {
    const r = await post(b.id, 'cancel');
    expect(r.status()).toBe(409);
    expect((await r.json()).error).toBe('cannot_cancel');
  });
  await step('Advance continues to in_transit then delivered', async () => {
    expect((await (await post(b.id, 'advance')).json()).shipment.status).toBe('in_transit');
    expect((await (await post(b.id, 'advance')).json()).shipment.status).toBe('delivered');
  });
  await step('A delivered shipment cannot advance or be cancelled', async () => {
    expect((await post(b.id, 'advance')).status()).toBe(409);
    expect((await post(b.id, 'cancel')).status()).toBe(409);
  });
  await step('Unknown shipment is 404', async () => {
    expect((await post(2147483000, 'cancel')).status()).toBe(404);
    expect((await post(2147483000, 'advance')).status()).toBe(404);
  });
  step.verify();
});
