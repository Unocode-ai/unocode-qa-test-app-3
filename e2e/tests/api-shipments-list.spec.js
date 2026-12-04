const { test, expect } = require('../fixtures');
const { apiSteps, apiToken, bearer, createShipment } = require('../helpers');

test.fail('API shipment list: newest first from page 1, paging limits and status filter', async ({ request, services, step: rawStep }) => {
  const step = apiSteps(rawStep);
  const token = await apiToken(request, services);
  const headers = bearer(token);
  const url = (p) => services.api + p;
  let a, b;

  await step('Create two shipments', async () => {
    a = await createShipment(request, services, token);
    b = await createShipment(request, services, token);
  });
  await step('Page 1 starts with the newest shipment', async () => {
    const r = await request.get(url('/shipments?page=1&limit=20'), { headers });
    expect(r.status()).toBe(200);
    const refs = (await r.json()).shipments.map((s) => s.reference);
    expect.soft(refs.slice(0, 2)).toEqual([b.reference, a.reference]);
  });
  await step('Default paging (no query) also starts with the newest', async () => {
    const refs = (await (await request.get(url('/shipments'), { headers })).json()).shipments.map((s) => s.reference);
    expect.soft(refs[0]).toBe(b.reference);
  });
  await step('Page 0 and out-of-range limits are 400', async () => {
    expect.soft((await request.get(url('/shipments?page=0'), { headers })).status()).toBe(400);
    expect.soft((await request.get(url('/shipments?limit=0'), { headers })).status()).toBe(400);
    expect.soft((await request.get(url('/shipments?limit=51'), { headers })).status()).toBe(400);
  });
  await step('Limit 50 is accepted and limit is respected', async () => {
    const r = await request.get(url('/shipments?page=1&limit=2'), { headers });
    expect(r.status()).toBe(200);
    expect.soft((await r.json()).shipments.length).toBe(2);
    expect.soft((await request.get(url('/shipments?page=1&limit=50'), { headers })).status()).toBe(200);
  });
  await step('Page 2 continues right after page 1 without overlap', async () => {
    const p1 = (await (await request.get(url('/shipments?page=1&limit=2'), { headers })).json()).shipments;
    const p2 = (await (await request.get(url('/shipments?page=2&limit=2'), { headers })).json()).shipments;
    expect.soft(p1.map((s) => s.id)).toEqual([b.id, a.id]);
    expect.soft(p2.length).toBe(2);
    expect.soft(p2[0].id).toBeLessThan(a.id);
    expect.soft(p2[0].id).toBe(Math.max(...p2.map((s) => s.id)));
    // the very next shipment after page 1 is the next newest one: ids on page 2 are all older than page 1
    const p3 = (await (await request.get(url('/shipments?page=1&limit=4'), { headers })).json()).shipments;
    expect.soft(p3.slice(2).map((s) => s.id)).toEqual(p2.map((s) => s.id));
  });
  await step('Status filter returns only that status', async () => {
    const c = await createShipment(request, services, token);
    expect((await request.post(url(`/shipments/${c.id}/cancel`), { headers })).status()).toBe(200);
    const f = await request.get(url('/shipments?status=cancelled&page=1&limit=50'), { headers });
    expect(f.status()).toBe(200);
    const { shipments } = await f.json();
    expect.soft(shipments.map((s) => s.reference)).toContain(c.reference);
    for (const s of shipments) expect.soft(s.status).toBe('cancelled');
    expect.soft((await request.get(url('/shipments?status=bogus'), { headers })).status()).toBe(400);
  });
  step.verify();
});
