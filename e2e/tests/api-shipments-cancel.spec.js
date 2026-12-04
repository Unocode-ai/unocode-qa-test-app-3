const { test, expect } = require('../fixtures');
const { apiSteps, apiToken, bearer, createShipment } = require('../helpers');

test.fail('API cancel rule: only a created shipment can be cancelled', async ({ request, services, step: rawStep }) => {
  const step = apiSteps(rawStep);
  const api = services.api;
  let token, h;

  await step('Sign in via the API', async () => {
    token = await apiToken(request, services);
    h = bearer(token);
  });

  await step('Cancelling a created shipment works; cancelling again is 409 cannot_cancel', async () => {
    const s = await createShipment(request, services, token);
    const r = await request.post(api + `/shipments/${s.id}/cancel`, { headers: h });
    expect(r.status()).toBe(200);
    expect((await r.json()).shipment.status).toBe('cancelled');
    const again = await request.post(api + `/shipments/${s.id}/cancel`, { headers: h });
    expect(again.status()).toBe(409);
    expect((await again.json()).error).toBe('cannot_cancel');
  });

  await step('A picked-up shipment cannot be cancelled (409 cannot_cancel) and stays picked_up', async () => {
    const s = await createShipment(request, services, token);
    expect((await request.post(api + `/shipments/${s.id}/advance`, { headers: h })).status()).toBe(200);
    const r = await request.post(api + `/shipments/${s.id}/cancel`, { headers: h });
    expect(r.status()).toBe(409);
    expect((await r.json()).error).toBe('cannot_cancel');
    const after = await request.get(api + '/shipments/' + s.id, { headers: h });
    expect((await after.json()).shipment.status).toBe('picked_up');
  });

  await step('An in-transit shipment cannot be cancelled', async () => {
    const s = await createShipment(request, services, token);
    await request.post(api + `/shipments/${s.id}/advance`, { headers: h });
    await request.post(api + `/shipments/${s.id}/advance`, { headers: h });
    const r = await request.post(api + `/shipments/${s.id}/cancel`, { headers: h });
    expect(r.status()).toBe(409);
  });

  await step('Cancelling an unknown shipment is 404', async () => {
    expect((await request.post(api + '/shipments/999999999/cancel', { headers: h })).status()).toBe(404);
  });

  step.verify();
});
