const { test, expect } = require('../fixtures');
const { uniq, apiToken, bearer, apiSteps } = require('../helpers');

test.fail('API shipments: create with quoted price, validation and unique reference', async ({ request, services, step: rawStep }) => {
  const step = apiSteps(rawStep);
  const token = await apiToken(request, services);
  const headers = bearer(token);
  const reference = uniq('API');
  let created;

  await step('POST /shipments creates a shipment priced by the pricing service', async () => {
    const r = await request.post(services.api + '/shipments', { headers, data: { reference, recipient: 'API Tester', zone: 'A', weightKg: 2, express: false } });
    expect(r.status()).toBe(201);
    created = (await r.json()).shipment;
    expect(created).toMatchObject({ reference, recipient: 'API Tester', zone: 'A', weightKg: 2, express: false, status: 'created' });
    expect(created.price).toBe(8.29); // (5 + 2.40) + 12% fuel
  });
  await step('GET /shipments/:id returns it', async () => {
    const r = await request.get(`${services.api}/shipments/${created.id}`, { headers });
    expect(r.status()).toBe(200);
    expect((await r.json()).shipment).toMatchObject({ id: created.id, reference });
  });
  await step('Unknown shipment id is 404', async () => {
    const r = await request.get(`${services.api}/shipments/2147483000`, { headers });
    expect(r.status()).toBe(404);
  });
  await step('Invalid bodies are 400', async () => {
    const ok = { reference: uniq('BAD'), recipient: 'X', zone: 'A', weightKg: 2 };
    for (const bad of [
      { ...ok, reference: '' },
      { ...ok, reference: 'R'.repeat(41) },
      { ...ok, recipient: '  ' },
      { ...ok, zone: 'D' },
      { ...ok, weightKg: 0 },
      { ...ok, weightKg: -3 },
      { ...ok, weightKg: 70.5 },
      { ...ok, weightKg: 'heavy' },
    ]) {
      const r = await request.post(services.api + '/shipments', { headers, data: bad });
      expect(r.status(), JSON.stringify(bad)).toBe(400);
    }
  });
  await step('A duplicate reference is 409 reference_taken', async () => {
    const r = await request.post(services.api + '/shipments', { headers, data: { reference, recipient: 'Other', zone: 'B', weightKg: 1 } });
    expect(r.status()).toBe(409);
    expect((await r.json()).error).toBe('reference_taken');
  });
  step.verify();
});
