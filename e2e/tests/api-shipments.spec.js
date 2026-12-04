const { test, expect } = require('../fixtures');
const { apiSteps, apiToken, bearer, uniq } = require('../helpers');

test.fail('API shipments: create with quoted price, duplicate reference, validation, fetch by id', async ({ request, services, step: rawStep }) => {
  const step = apiSteps(rawStep);
  const headers = bearer(await apiToken(request, services));
  const url = (p) => services.api + p;
  let a;

  await step('Create a shipment: 201 with a quoted price', async () => {
    const reference = uniq('API');
    const r = await request.post(url('/shipments'), { data: { reference, recipient: 'API Tester', zone: 'B', weightKg: 10, express: false }, headers });
    expect(r.status()).toBe(201);
    a = (await r.json()).shipment;
    expect(a.reference).toBe(reference);
    expect(a.status).toBe('created');
    expect(a.price).toBeCloseTo((8 + 12) * 1.12, 2);
  });
  await step('Duplicate reference is 409 reference_taken', async () => {
    const r = await request.post(url('/shipments'), { data: { reference: a.reference, recipient: 'x', zone: 'A', weightKg: 1 }, headers });
    expect.soft(r.status()).toBe(409);
    expect.soft((await r.json()).error).toBe('reference_taken');
  });
  await step('Invalid bodies are 400', async () => {
    const ok = { reference: uniq('BAD'), recipient: 'x', zone: 'A', weightKg: 1 };
    for (const bad of [{ reference: '' }, { recipient: '' }, { zone: 'Z' }, { weightKg: 0 }, { weightKg: 71 }, { weightKg: 'abc' }]) {
      const r = await request.post(url('/shipments'), { data: { ...ok, ...bad }, headers });
      expect.soft(r.status(), JSON.stringify(bad)).toBe(400);
    }
  });
  await step('GET /shipments/:id returns the shipment; unknown id is 404', async () => {
    const r = await request.get(url('/shipments/' + a.id), { headers });
    expect(r.status()).toBe(200);
    expect((await r.json()).shipment.reference).toBe(a.reference);
    expect((await request.get(url('/shipments/999999999'), { headers })).status()).toBe(404);
  });
  step.verify();
});
