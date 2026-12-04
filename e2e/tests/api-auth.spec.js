const { test, expect } = require('../fixtures');
const { apiSteps } = require('../helpers');

test('API auth: login, rejected credentials, protected routes and /meta', async ({ request, services, step: rawStep }) => {
  const step = apiSteps(rawStep);
  await step('GET /health is ok', async () => {
    const r = await request.get(services.api + '/health');
    expect(r.status()).toBe(200);
    expect((await r.json()).ok).toBe(true);
  });
  await step('GET /meta works without sign-in', async () => {
    const r = await request.get(services.api + '/meta');
    expect(r.status()).toBe(200);
    const body = await r.json();
    expect(body.environment).toBe('test');
    expect(Number.isInteger(body.maxShipmentsPerDay)).toBe(true);
  });
  await step('Login with the test account returns a token', async () => {
    const r = await request.post(services.api + '/auth/login', { data: { email: process.env.E2E_USERNAME, password: process.env.E2E_PASSWORD } });
    expect(r.status()).toBe(200);
    expect(typeof (await r.json()).token).toBe('string');
  });
  await step('Wrong password is 401', async () => {
    const r = await request.post(services.api + '/auth/login', { data: { email: process.env.E2E_USERNAME, password: 'wrong-password' } });
    expect(r.status()).toBe(401);
  });
  await step('Unknown user is 401', async () => {
    const r = await request.post(services.api + '/auth/login', { data: { email: 'nobody@example.com', password: 'x' } });
    expect(r.status()).toBe(401);
  });
  await step('Shipment routes without a token are 401', async () => {
    expect((await request.get(services.api + '/shipments')).status()).toBe(401);
    expect((await request.post(services.api + '/shipments', { data: {} })).status()).toBe(401);
    expect((await request.get(services.api + '/shipments/1')).status()).toBe(401);
    expect((await request.post(services.api + '/shipments/1/cancel')).status()).toBe(401);
    expect((await request.get(services.api + '/shipments', { headers: { authorization: 'Bearer not-a-token' } })).status()).toBe(401);
  });
  step.verify();
});
