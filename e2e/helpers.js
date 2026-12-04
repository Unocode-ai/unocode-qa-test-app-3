// Shared helpers for the Fleetline e2e specs.
const uniq = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

async function apiToken(request, services) {
  const r = await request.post(services.api + '/auth/login', {
    data: { email: process.env.E2E_USERNAME, password: process.env.E2E_PASSWORD },
  });
  if (r.status() !== 200) throw new Error('API login failed with status ' + r.status());
  return (await r.json()).token;
}

const bearer = (token) => ({ authorization: `Bearer ${token}` });

async function createShipment(request, services, token, overrides = {}) {
  const data = { reference: uniq('E2E'), recipient: 'E2E Recipient', zone: 'A', weightKg: 2, express: false, ...overrides };
  const r = await request.post(services.api + '/shipments', { data, headers: bearer(token) });
  if (r.status() !== 201) throw new Error('createShipment failed with status ' + r.status());
  return (await r.json()).shipment;
}

// The `step` fixture swallows exceptions when the test has no page (a `return` inside its `finally`),
// so API/gRPC specs record each step's failure here and re-throw it with verify() at the end of the test.
function apiSteps(rawStep) {
  const errors = [];
  const step = (caption, fn) => rawStep(caption, async () => {
    try { return await fn(); } catch (e) { errors.push(`${caption}: ${e.message}`); throw e; }
  });
  step.verify = () => {
    if (errors.length) throw new Error(`${errors.length} step(s) failed:\n- ` + errors.join('\n- '));
  };
  return step;
}

module.exports = { uniq, apiToken, bearer, createShipment, apiSteps };
