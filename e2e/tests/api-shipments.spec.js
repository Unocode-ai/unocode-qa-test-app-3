const { test, expect } = require('../fixtures');
const { apiSteps, apiToken, bearer, createShipment, uniq } = require('../helpers');

test.fail('API shipments: create, validation, duplicate reference and forward-only status flow', async ({ request, services, step: rawStep }) => {
  const step = apiSteps(rawStep);
  const api = services.api;
  let token, h, s1;

  await step('Sign in via the API', async () => {
    token = await apiToken(request, services);
    h = bearer(token);
  });

  await step('POST /shipments creates a shipment with the quoted price', async () => {
    const reference = uniq('API');
    const r = await request.post(api + '/shipments', { data: { reference, recipient: 'Api Recipient', zone: 'A', weightKg: 2, express: false }, headers: h });
    expect(r.status()).toBe(201);
    s1 = (await r.json()).shipment;
    expect(s1).toMatchObject({ reference, recipient: 'Api Recipient', zone: 'A', weightKg: 2, express: false, price: 8.29, status: 'created' });
    expect(typeof s1.id).toBe('number');
  });

  await step('A duplicate reference is rejected with 409 reference_taken', async () => {
    const r = await request.post(api + '/shipments', { data: { reference: s1.reference, recipient: 'Other', zone: 'B', weightKg: 1 }, headers: h });
    expect(r.status()).toBe(409);
    expect((await r.json()).error).toBe('reference_taken');
  });

  await step('Invalid bookings are rejected with 400', async () => {
    const ok = { reference: uniq('BAD'), recipient: 'R', zone: 'A', weightKg: 5 };
    const bad = [
      [{ ...ok, reference: '' }, 'invalid_reference'],
      [{ ...ok, recipient: '' }, 'invalid_recipient'],
      [{ ...ok, zone: 'D' }, 'invalid_zone'],
      [{ ...ok, weightKg: 0 }, 'invalid_weight'],
      [{ ...ok, weightKg: 70.5 }, 'invalid_weight'],
      [{ ...ok, weightKg: -3 }, 'invalid_weight'],
    ];
    for (const [data, error] of bad) {
      const r = await request.post(api + '/shipments', { data, headers: h });
      expect(r.status(), error).toBe(400);
      expect((await r.json()).error).toBe(error);
    }
  });

  await step('GET /shipments/:id returns it; unknown id is 404', async () => {
    const r = await request.get(api + '/shipments/' + s1.id, { headers: h });
    expect(r.status()).toBe(200);
    expect((await r.json()).shipment.reference).toBe(s1.reference);
    expect((await request.get(api + '/shipments/999999999', { headers: h })).status()).toBe(404);
  });

  await step('Advance moves forward only: created > picked_up > in_transit > delivered', async () => {
    const s2 = await createShipment(request, services, token, { zone: 'C', weightKg: 25, express: true });
    for (const next of ['picked_up', 'in_transit', 'delivered']) {
      const r = await request.post(api + `/shipments/${s2.id}/advance`, { headers: h });
      expect(r.status()).toBe(200);
      expect((await r.json()).shipment.status).toBe(next);
    }
    const r = await request.post(api + `/shipments/${s2.id}/advance`, { headers: h });
    expect(r.status()).toBe(409);
  });

  step.verify();
});
