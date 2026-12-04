const { test, expect } = require('../fixtures');
const { apiSteps, apiToken, bearer, createShipment } = require('../helpers');

test.fail('API shipment listing: newest first, pages start at 1, limit 1-50, status filter', async ({ request, services, step: rawStep }) => {
  const step = apiSteps(rawStep);
  const api = services.api;
  let h, older, newer;

  await step('Create two shipments', async () => {
    const token = await apiToken(request, services);
    h = bearer(token);
    older = await createShipment(request, services, token);
    newer = await createShipment(request, services, token);
  });

  await step('Page 1 (default) lists the newest shipment first', async () => {
    const r = await request.get(api + '/shipments?page=1&limit=20', { headers: h });
    expect(r.status()).toBe(200);
    const list = (await r.json()).shipments;
    expect(list.map((s) => s.reference).slice(0, 2)).toEqual([newer.reference, older.reference]);
  });

  await step('page=1&limit=1 is the very first shipment; page=2&limit=1 is the next one', async () => {
    const p1 = (await (await request.get(api + '/shipments?page=1&limit=1', { headers: h })).json()).shipments;
    expect(p1.map((s) => s.reference)).toEqual([newer.reference]);
    const p2 = (await (await request.get(api + '/shipments?page=2&limit=1', { headers: h })).json()).shipments;
    expect(p2.map((s) => s.reference)).toEqual([older.reference]);
  });

  await step('Page and limit out of range are 400', async () => {
    for (const q of ['page=0', 'page=-1', 'limit=0', 'limit=51']) {
      expect((await request.get(api + '/shipments?' + q, { headers: h })).status(), q).toBe(400);
    }
    expect((await request.get(api + '/shipments?page=1&limit=50', { headers: h })).status()).toBe(200);
  });

  await step('Status filter returns only shipments with that status', async () => {
    const c = await request.post(api + `/shipments/${older.id}/cancel`, { headers: h });
    expect(c.status()).toBe(200);
    const r = await request.get(api + '/shipments?status=cancelled&page=1&limit=50', { headers: h });
    expect(r.status()).toBe(200);
    const list = (await r.json()).shipments;
    expect(list.map((s) => s.reference)).toContain(older.reference);
    expect(list.map((s) => s.reference)).not.toContain(newer.reference);
    expect(list.every((s) => s.status === 'cancelled')).toBe(true);
    expect((await request.get(api + '/shipments?status=bogus', { headers: h })).status()).toBe(400);
  });

  step.verify();
});
