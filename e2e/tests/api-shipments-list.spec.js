const { test, expect } = require('../fixtures');
const { apiToken, bearer, createShipment, apiSteps } = require('../helpers');

test.fail('API shipments list: pages start at 1, newest first, limit bounds, status filter', async ({ request, services, step: rawStep }) => {
  const step = apiSteps(rawStep);
  const token = await apiToken(request, services);
  const headers = bearer(token);
  const first = await createShipment(request, services, token);
  const second = await createShipment(request, services, token);
  const list = (qs) => request.get(`${services.api}/shipments${qs}`, { headers });

  await step('Page 1 returns the newest shipments first', async () => {
    const r = await list('?page=1&limit=2');
    expect(r.status()).toBe(200);
    const { shipments } = await r.json();
    expect(shipments.map((s) => s.id)).toEqual([second.id, first.id]);
  });
  await step('Page 2 with limit 1 is the second newest', async () => {
    const r = await list('?page=2&limit=1');
    expect(r.status()).toBe(200);
    const { shipments } = await r.json();
    expect(shipments.map((s) => s.id)).toEqual([first.id]);
  });
  await step('Defaults work without query parameters', async () => {
    const r = await list('');
    expect(r.status()).toBe(200);
    expect((await r.json()).shipments.length).toBeGreaterThan(0);
  });
  await step('Page 0 and out-of-range limits are 400', async () => {
    expect((await list('?page=0')).status()).toBe(400);
    expect((await list('?limit=0')).status()).toBe(400);
    expect((await list('?limit=51')).status()).toBe(400);
    expect((await list('?limit=50')).status()).toBe(200);
  });
  await step('Status filter returns only that status', async () => {
    const cancel = await request.post(`${services.api}/shipments/${second.id}/cancel`, { headers });
    expect(cancel.status()).toBe(200);
    const r = await list('?status=cancelled&limit=50');
    expect(r.status()).toBe(200);
    const { shipments } = await r.json();
    expect(shipments.length).toBeGreaterThan(0);
    expect(shipments.every((s) => s.status === 'cancelled')).toBe(true);
    expect(shipments.map((s) => s.id)).toContain(second.id);
    expect(shipments.map((s) => s.id)).not.toContain(first.id);
  });
  await step('Unknown status is 400', async () => {
    expect((await list('?status=bogus')).status()).toBe(400);
  });
  step.verify();
});
