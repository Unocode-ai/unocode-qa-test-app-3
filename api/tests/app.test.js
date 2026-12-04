import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';

const baseConfig = () => ({
  corsOrigins: ['*'],
  appEnv: 'test',
  maxShipmentsPerDay: 3,
  rateLimitPerMinute: 120,
  jwtSecret: 'a-test-secret-that-is-at-least-32-characters',
});

const shipmentRow = (over = {}) => ({
  id: 1, reference: 'REF-1', recipient: 'Ann', zone: 'A', weight_kg: '2.5', express: false,
  price: '10.00', status: 'created', created_at: new Date('2024-01-01T00:00:00Z'), ...over,
});

// Fake pg pool that dispatches on the SQL text. Every call is recorded in `calls`.
function makePool({ users = [], shipments = [], todayCount = 0, insertError } = {}) {
  const calls = [];
  const pool = {
    calls,
    query: vi.fn(async (sql, params = []) => {
      calls.push({ sql, params });
      if (/from users/.test(sql)) return { rows: users.filter((u) => u.email === params[0]) };
      if (/count\(\*\)/.test(sql)) return { rows: [{ n: todayCount }] };
      if (/^\s*insert into shipments/.test(sql)) {
        if (insertError) throw insertError;
        return { rows: [shipmentRow({ reference: params[0], recipient: params[1], zone: params[2], weight_kg: params[3], express: params[4], price: params[5] })] };
      }
      if (/^\s*update shipments/.test(sql)) {
        const found = shipments.find((s) => s.id === params[params.length - 1]);
        return { rows: [{ ...found, status: /'cancelled'/.test(sql) ? 'cancelled' : params[0] }] };
      }
      if (/from shipments where id/.test(sql)) return { rows: shipments.filter((s) => s.id === params[0]) };
      if (/from shipments/.test(sql)) return { rows: shipments };
      return { rows: [] };
    }),
  };
  return pool;
}

function makeRedis(start = 0) {
  const counts = new Map();
  return {
    incr: vi.fn(async (k) => {
      const n = (counts.get(k) ?? start) + 1;
      counts.set(k, n);
      return n;
    }),
    expire: vi.fn(async () => 1),
  };
}

function setup(opts = {}) {
  const pool = opts.pool ?? makePool();
  const redis = opts.redis ?? makeRedis();
  const pricing = opts.pricing ?? { quote: vi.fn(async () => ({ total: 12.34 })) };
  const config = { ...baseConfig(), ...(opts.config ?? {}) };
  const app = createApp({ pool, redis, pricing, config });
  return { app, pool, redis, pricing, config };
}

const loginUser = async () => {
  const hash = await bcrypt.hash('s3cret-pass', 4);
  return { id: 7, email: 'op@example.com', password_hash: hash };
};

async function signedIn(opts = {}) {
  const user = await loginUser();
  const pool = opts.pool ?? makePool({ users: [user], ...(opts.poolOpts ?? {}) });
  const ctx = setup({ ...opts, pool });
  const res = await request(ctx.app).post('/auth/login').send({ email: user.email, password: 's3cret-pass' });
  return { ...ctx, token: res.body.token, auth: { Authorization: `Bearer ${res.body.token}` } };
}

const validBody = (over = {}) => ({ reference: 'REF-NEW', recipient: 'Bob', zone: 'B', weightKg: 3, ...over });

describe('app', () => {
  describe('[B3.1] authentication required', () => {
    it('[B3.1] GET /shipments without a token returns 401 unauthorized', async () => {
      const { app } = setup();
      const res = await request(app).get('/shipments');
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'unauthorized' });
    });

    it('[B3.1] POST /shipments without a token returns 401 unauthorized', async () => {
      const { app, pool } = setup();
      const res = await request(app).post('/shipments').send(validBody());
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'unauthorized' });
      expect(pool.query).not.toHaveBeenCalled();
    });

    it('[B3.1] GET /shipments with a bad token returns 401 unauthorized', async () => {
      const { app } = setup();
      const res = await request(app).get('/shipments').set('Authorization', 'Bearer not.a.token');
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'unauthorized' });
    });

    it('[B3.1] POST /shipments with a bad token returns 401 unauthorized', async () => {
      const { app } = setup();
      const res = await request(app).post('/shipments').set('Authorization', 'Bearer garbage').send(validBody());
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'unauthorized' });
    });

    it('[B3.1] a token signed with another secret is rejected', async () => {
      const a = await signedIn({ config: { jwtSecret: 'another-secret-that-is-also-32-chars-long!' } });
      const { app } = setup();
      const res = await request(app).get('/shipments').set(a.auth);
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'unauthorized' });
    });
  });

  describe('[B3.2] GET /meta', () => {
    it('[B3.2] returns environment and maxShipmentsPerDay from config without sign-in', async () => {
      const { app } = setup({ config: { appEnv: 'production', maxShipmentsPerDay: 42 } });
      const res = await request(app).get('/meta');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ environment: 'production', maxShipmentsPerDay: 42 });
    });
  });

  describe('[B3.3] POST /auth/login', () => {
    it('[B3.3] unknown email returns 401 invalid_credentials', async () => {
      const { app } = setup();
      const res = await request(app).post('/auth/login').send({ email: 'nobody@example.com', password: 'x' });
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'invalid_credentials' });
    });

    it('[B3.3] wrong password returns 401 invalid_credentials', async () => {
      const user = await loginUser();
      const { app } = setup({ pool: makePool({ users: [user] }) });
      const res = await request(app).post('/auth/login').send({ email: user.email, password: 'wrong' });
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'invalid_credentials' });
    });

    it('[B3.3] missing body returns 401 invalid_credentials', async () => {
      const { app } = setup();
      const res = await request(app).post('/auth/login').send({});
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'invalid_credentials' });
    });

    it('[B3.3] correct credentials return a token that works on /shipments', async () => {
      const user = await loginUser();
      const { app } = setup({ pool: makePool({ users: [user] }) });
      const login = await request(app).post('/auth/login').send({ email: user.email, password: 's3cret-pass' });
      expect(login.status).toBe(200);
      expect(typeof login.body.token).toBe('string');
      const res = await request(app).get('/shipments').set('Authorization', `Bearer ${login.body.token}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ shipments: [] });
    });

    it('[B3.3] email is matched case-insensitively and trimmed', async () => {
      const user = await loginUser();
      const { app } = setup({ pool: makePool({ users: [user] }) });
      const res = await request(app).post('/auth/login').send({ email: '  OP@Example.com ', password: 's3cret-pass' });
      expect(res.status).toBe(200);
      expect(res.body.token).toBeTruthy();
    });
  });

  describe('[B3.4] duplicate reference', () => {
    it('[B3.4] a non-duplicate database error is not reported as reference_taken', async () => {
      const err = Object.assign(new Error('boom'), { code: '08006' });
      const ctx = await signedIn({ poolOpts: { insertError: err } });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const res = await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody());
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'internal_error' });
    });

    it('[B3.4] a new reference is created with 201 and the quoted price', async () => {
      const ctx = await signedIn();
      const res = await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody());
      expect(res.status).toBe(201);
      expect(res.body.shipment).toMatchObject({ reference: 'REF-NEW', recipient: 'Bob', zone: 'B', price: 12.34 });
      expect(ctx.pricing.quote).toHaveBeenCalledWith({ zone: 'B', weightKg: 3, express: false });
    });
  });

  describe('[B3.5] daily booking limit', () => {
    it('[B3.5] returns 429 daily_limit_reached when the user already has the max today', async () => {
      const ctx = await signedIn({ poolOpts: { todayCount: 3 } });
      const res = await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody());
      expect(res.status).toBe(429);
      expect(res.body).toEqual({ error: 'daily_limit_reached' });
      expect(ctx.pricing.quote).not.toHaveBeenCalled();
      expect(ctx.pool.calls.some((c) => /^\s*insert/.test(c.sql))).toBe(false);
    });

    it('[B3.5] returns 201 when the user is one below the limit', async () => {
      const ctx = await signedIn({ poolOpts: { todayCount: 2 } });
      const res = await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody());
      expect(res.status).toBe(201);
    });

    it('[B3.5] the daily count is queried for the signed-in user', async () => {
      const ctx = await signedIn({ poolOpts: { todayCount: 0 } });
      await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody());
      const count = ctx.pool.calls.find((c) => /count\(\*\)/.test(c.sql));
      expect(count.params).toEqual([7]);
    });

    it('[B3.5] the limit comes from config', async () => {
      const ctx = await signedIn({ config: { maxShipmentsPerDay: 1 }, poolOpts: { todayCount: 1 } });
      const res = await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody());
      expect(res.status).toBe(429);
      expect(res.body.error).toBe('daily_limit_reached');
    });
  });

  describe('[B3.6] rate limit', () => {
    it('[B3.6] the 120th request in a minute still passes', async () => {
      const ctx = await signedIn({ redis: makeRedis(119) });
      const res = await request(ctx.app).get('/shipments').set(ctx.auth);
      expect(res.status).toBe(200);
    });

    it('[B3.6] the 121st request in a minute returns 429 rate_limited', async () => {
      const ctx = await signedIn({ redis: makeRedis(120) });
      const res = await request(ctx.app).get('/shipments').set(ctx.auth);
      expect(res.status).toBe(429);
      expect(res.body).toEqual({ error: 'rate_limited' });
    });

    it('[B3.6] counts per user per minute and sets a 60s expiry on the first hit', async () => {
      const ctx = await signedIn();
      await request(ctx.app).get('/shipments').set(ctx.auth);
      await request(ctx.app).get('/shipments').set(ctx.auth);
      expect(ctx.redis.incr).toHaveBeenCalledTimes(2);
      const key = ctx.redis.incr.mock.calls[0][0];
      expect(key).toMatch(/^rl:7:\d+$/);
      expect(ctx.redis.expire).toHaveBeenCalledTimes(1);
      expect(ctx.redis.expire).toHaveBeenCalledWith(key, 60);
    });

    it('[B3.6] a rate-limited request does not reach the database', async () => {
      const ctx = await signedIn({ redis: makeRedis(500) });
      const before = ctx.pool.query.mock.calls.length;
      await request(ctx.app).get('/shipments').set(ctx.auth);
      expect(ctx.pool.query.mock.calls.length).toBe(before);
    });
  });

  describe('[B3.7] cancel', () => {
    it('[B3.7] cancelling a created shipment returns 200 with status cancelled', async () => {
      const ctx = await signedIn({ poolOpts: { shipments: [shipmentRow({ id: 5, status: 'created' })] } });
      const res = await request(ctx.app).post('/shipments/5/cancel').set(ctx.auth);
      expect(res.status).toBe(200);
      expect(res.body.shipment).toMatchObject({ id: 5, status: 'cancelled' });
    });

    it('[B3.7] cancelling an unknown id returns 404 not_found', async () => {
      const ctx = await signedIn({ poolOpts: { shipments: [] } });
      const res = await request(ctx.app).post('/shipments/999/cancel').set(ctx.auth);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'not_found' });
    });

    it.each(['in_transit', 'delivered', 'cancelled'])('[B3.7] cancelling a %s shipment returns 409 cannot_cancel', async (status) => {
      const ctx = await signedIn({ poolOpts: { shipments: [shipmentRow({ id: 5, status })] } });
      const res = await request(ctx.app).post('/shipments/5/cancel').set(ctx.auth);
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: 'cannot_cancel' });
    });
  });

  describe('[B3.8] list', () => {
    const listCall = (ctx) => ctx.pool.calls.find((c) => /from shipments where \(\$1/.test(c.sql));

    it('[B3.8] GET /shipments?status=bogus returns 400 invalid_status', async () => {
      const ctx = await signedIn();
      const res = await request(ctx.app).get('/shipments?status=bogus').set(ctx.auth);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'invalid_status' });
      expect(listCall(ctx)).toBeUndefined();
    });

    it('[B3.8] GET /shipments?status=cancelled passes the status to the query', async () => {
      const ctx = await signedIn({ poolOpts: { shipments: [shipmentRow({ status: 'cancelled' })] } });
      const res = await request(ctx.app).get('/shipments?status=cancelled').set(ctx.auth);
      expect(res.status).toBe(200);
      expect(listCall(ctx).params[0]).toBe('cancelled');
      expect(res.body.shipments).toHaveLength(1);
      expect(res.body.shipments[0]).toMatchObject({ status: 'cancelled', weightKg: 2.5, price: 10 });
    });

    it('[B3.8] page=0 returns 400 invalid_page and limit=51 returns 400 invalid_limit', async () => {
      const ctx = await signedIn();
      const a = await request(ctx.app).get('/shipments?page=0').set(ctx.auth);
      const b = await request(ctx.app).get('/shipments?limit=51').set(ctx.auth);
      expect(a.status).toBe(400);
      expect(a.body).toEqual({ error: 'invalid_page' });
      expect(b.status).toBe(400);
      expect(b.body).toEqual({ error: 'invalid_limit' });
    });
  });

  describe('[B3.9] pricing failure', () => {
    it('[characterisation] [B3.9] pricing.quote rejecting returns 502 pricing_unavailable and inserts nothing', async () => {
      const pricing = { quote: vi.fn(async () => { throw new Error('upstream down'); }) };
      const ctx = await signedIn({ pricing });
      const res = await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody());
      expect(res.status).toBe(502);
      expect(res.body.error).toBe('pricing_unavailable');
      expect(res.body.detail).toBe('upstream down');
      expect(ctx.pool.calls.some((c) => /^\s*insert/.test(c.sql))).toBe(false);
    });

    it('[characterisation] [B3.9] the error details field is used as detail when present', async () => {
      const pricing = { quote: vi.fn(async () => { throw Object.assign(new Error('x'), { details: 'bad zone' }); }) };
      const ctx = await signedIn({ pricing });
      const res = await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody());
      expect(res.status).toBe(502);
      expect(res.body.detail).toBe('bad zone');
    });
  });

  describe('[B1.1] advance', () => {
    const updateCall = (ctx) => ctx.pool.calls.find((c) => /^\s*update shipments/.test(c.sql));

    it('[B1.1] advancing a created shipment updates it to picked_up and returns 200', async () => {
      const ctx = await signedIn({ poolOpts: { shipments: [shipmentRow({ id: 5, status: 'created' })] } });
      const res = await request(ctx.app).post('/shipments/5/advance').set(ctx.auth);
      expect(res.status).toBe(200);
      expect(res.body.shipment).toMatchObject({ id: 5, status: 'picked_up' });
      expect(updateCall(ctx).params).toEqual(['picked_up', 5]);
    });

    it.each([
      ['picked_up', 'in_transit'],
      ['in_transit', 'delivered'],
    ])('[B1.1] advancing a %s shipment moves it to %s', async (from, to) => {
      const ctx = await signedIn({ poolOpts: { shipments: [shipmentRow({ id: 5, status: from })] } });
      const res = await request(ctx.app).post('/shipments/5/advance').set(ctx.auth);
      expect(res.status).toBe(200);
      expect(res.body.shipment.status).toBe(to);
      expect(updateCall(ctx).params).toEqual([to, 5]);
    });
  });

  describe('[B1.2] advance a finished shipment', () => {
    it('[B1.2] advancing a delivered shipment returns 409 cannot_advance and runs no update', async () => {
      const ctx = await signedIn({ poolOpts: { shipments: [shipmentRow({ id: 5, status: 'delivered' })] } });
      const res = await request(ctx.app).post('/shipments/5/advance').set(ctx.auth);
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: 'cannot_advance' });
      expect(ctx.pool.calls.some((c) => /^\s*update/.test(c.sql))).toBe(false);
    });

    it('[B1.2] advancing a cancelled shipment returns 409 cannot_advance and runs no update', async () => {
      const ctx = await signedIn({ poolOpts: { shipments: [shipmentRow({ id: 5, status: 'cancelled' })] } });
      const res = await request(ctx.app).post('/shipments/5/advance').set(ctx.auth);
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: 'cannot_advance' });
      expect(ctx.pool.calls.some((c) => /^\s*update/.test(c.sql))).toBe(false);
    });
  });

  describe('[B1.3] advance unknown id / unauthenticated', () => {
    it('[B1.3] advancing an unknown id returns 404 not_found', async () => {
      const ctx = await signedIn({ poolOpts: { shipments: [] } });
      const res = await request(ctx.app).post('/shipments/999/advance').set(ctx.auth);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'not_found' });
      expect(ctx.pool.calls.some((c) => /^\s*update/.test(c.sql))).toBe(false);
    });

    it('[B1.3] advancing without a token returns 401 unauthorized and touches no shipment', async () => {
      const { app, pool } = setup({ pool: makePool({ shipments: [shipmentRow({ id: 5 })] }) });
      const res = await request(app).post('/shipments/5/advance');
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'unauthorized' });
      expect(pool.query).not.toHaveBeenCalled();
    });
  });

  describe('[B1.4] get by id', () => {
    it('[characterisation] [B1.4] GET /shipments/:id returns the shipment in camelCase with numeric weightKg and price', async () => {
      const ctx = await signedIn({ poolOpts: { shipments: [shipmentRow({ id: 5, weight_kg: '2.50', price: '19.90' })] } });
      const res = await request(ctx.app).get('/shipments/5').set(ctx.auth);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        shipment: {
          id: 5, reference: 'REF-1', recipient: 'Ann', zone: 'A', weightKg: 2.5, express: false,
          price: 19.9, status: 'created', createdAt: '2024-01-01T00:00:00.000Z',
        },
      });
      expect(typeof res.body.shipment.weightKg).toBe('number');
      expect(typeof res.body.shipment.price).toBe('number');
    });

    it('[characterisation] [B1.4] GET /shipments/:id with an unknown id returns 404 not_found', async () => {
      const ctx = await signedIn({ poolOpts: { shipments: [shipmentRow({ id: 5 })] } });
      const res = await request(ctx.app).get('/shipments/999').set(ctx.auth);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'not_found' });
    });
  });

  describe('[B1.5] POST /shipments validation', () => {
    it.each([
      ['missing reference', { reference: undefined }, 'invalid_reference'],
      ['blank reference', { reference: '   ' }, 'invalid_reference'],
      ['reference of 41 characters', { reference: 'x'.repeat(41) }, 'invalid_reference'],
      ['missing recipient', { recipient: '' }, 'invalid_recipient'],
      ['unknown zone', { zone: 'Z' }, 'invalid_zone'],
      ['missing zone', { zone: undefined }, 'invalid_zone'],
      ['weight 70.01', { weightKg: 70.01 }, 'invalid_weight'],
      ['weight 0', { weightKg: 0 }, 'invalid_weight'],
      ['negative weight', { weightKg: -1 }, 'invalid_weight'],
      ['non-numeric weight', { weightKg: 'heavy' }, 'invalid_weight'],
    ])('[B1.5] %s returns 400 with the matching code without counting or pricing', async (_name, over, code) => {
      const ctx = await signedIn();
      const res = await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody(over));
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: code });
      expect(ctx.pool.calls.some((c) => /count\(\*\)/.test(c.sql))).toBe(false);
      expect(ctx.pool.calls.some((c) => /^\s*insert/.test(c.sql))).toBe(false);
      expect(ctx.pricing.quote).not.toHaveBeenCalled();
    });

    it('[B1.5] a weight of exactly 70 and a 40-character reference are accepted', async () => {
      const ctx = await signedIn();
      const res = await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody({ weightKg: 70, reference: 'x'.repeat(40) }));
      expect(res.status).toBe(201);
    });
  });

  describe('[B1.6] health', () => {
    it('[characterisation] [B1.6] GET /health returns 200 {ok:true} when the pool query succeeds', async () => {
      const { app, pool } = setup();
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
      expect(pool.query).toHaveBeenCalledTimes(1);
    });

    it('[characterisation] [B1.6] GET /health returns 503 {ok:false} when the pool query rejects', async () => {
      const pool = { query: vi.fn(async () => { throw new Error('db down'); }) };
      const { app } = setup({ pool });
      const res = await request(app).get('/health');
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ ok: false });
    });
  });

  describe('[B1.7] CORS', () => {
    const origin = 'https://app.example.com';

    it('[B1.7] a listed Origin gets access-control-allow-origin echoing it', async () => {
      const { app } = setup({ config: { corsOrigins: [origin] } });
      const res = await request(app).get('/health').set('Origin', origin);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
    });

    it('[B1.7] an unlisted Origin gets no access-control-allow-origin header', async () => {
      const { app } = setup({ config: { corsOrigins: [origin] } });
      const res = await request(app).get('/health').set('Origin', 'https://evil.example.com');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('[B1.7] a request without an Origin gets no access-control-allow-origin header', async () => {
      const { app } = setup({ config: { corsOrigins: [origin] } });
      const res = await request(app).get('/health');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('[B1.7] an OPTIONS request returns 204', async () => {
      const { app } = setup({ config: { corsOrigins: [origin] } });
      const res = await request(app).options('/shipments').set('Origin', origin);
      expect(res.status).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
    });

    it('[B1.7] an OPTIONS request from an unlisted origin returns 204 without the allow-origin header', async () => {
      const { app } = setup({ config: { corsOrigins: [origin] } });
      const res = await request(app).options('/shipments').set('Origin', 'https://evil.example.com');
      expect(res.status).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('[B1.8] pricing request and stored price', () => {
    it('[characterisation] [B1.8] uppercases the zone and passes express true only for boolean true', async () => {
      const ctx = await signedIn();
      const res = await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody({ zone: 'c', weightKg: '4.5', express: true }));
      expect(res.status).toBe(201);
      expect(ctx.pricing.quote).toHaveBeenCalledTimes(1);
      expect(ctx.pricing.quote).toHaveBeenCalledWith({ zone: 'C', weightKg: 4.5, express: true });
    });

    it.each(['true', 1, 'yes', null])('[characterisation] [B1.8] express %j is passed to pricing as false', async (express) => {
      const ctx = await signedIn();
      const res = await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody({ express }));
      expect(res.status).toBe(201);
      expect(ctx.pricing.quote).toHaveBeenCalledWith({ zone: 'B', weightKg: 3, express: false });
    });

    it('[characterisation] [B1.8] inserts the quoted total as the price', async () => {
      const pricing = { quote: vi.fn(async () => ({ total: 99.5 })) };
      const ctx = await signedIn({ pricing });
      const res = await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody());
      const insert = ctx.pool.calls.find((c) => /^\s*insert into shipments/.test(c.sql));
      expect(insert.params[5]).toBe(99.5);
      expect(res.body.shipment.price).toBe(99.5);
    });
  });

  describe('[B2] auth guard, list defaults and input edge cases', () => {
    const shipmentCalls = (pool) => pool.calls.filter((c) => /shipments/.test(c.sql));

    it('[B2.1] GET /shipments/1 without a token returns 401 unauthorized and runs no query', async () => {
      const { app, pool } = setup();
      const res = await request(app).get('/shipments/1');
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'unauthorized' });
      expect(pool.query).not.toHaveBeenCalled();
    });

    it('[B2.2] POST /shipments/1/cancel without a token returns 401 unauthorized and runs no update', async () => {
      const { app, pool } = setup({ pool: makePool({ shipments: [shipmentRow()] }) });
      const res = await request(app).post('/shipments/1/cancel');
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'unauthorized' });
      expect(pool.query).not.toHaveBeenCalled();
    });

    it('[characterisation] [B2.3] a valid token without the Bearer prefix is still accepted', async () => {
      const ctx = await signedIn();
      const res = await request(ctx.app).get('/shipments').set('Authorization', ctx.token);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ shipments: [] });
    });

    it('[B2.4] GET /shipments with no query params uses limit 20 and status null, returning {shipments: []}', async () => {
      const ctx = await signedIn();
      const res = await request(ctx.app).get('/shipments').set(ctx.auth);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ shipments: [] });
      const list = shipmentCalls(ctx.pool)[0];
      expect(list.params[0]).toBeNull();
      expect(list.params[1]).toBe(20);
    });

    it('[B2.5] GET /shipments?limit=50 passes limit 50 to the query', async () => {
      const ctx = await signedIn();
      const res = await request(ctx.app).get('/shipments?limit=50').set(ctx.auth);
      expect(res.status).toBe(200);
      expect(shipmentCalls(ctx.pool)[0].params[1]).toBe(50);
    });

    it('[B2.5] GET /shipments?limit=abc returns 400 invalid_limit', async () => {
      const ctx = await signedIn();
      const res = await request(ctx.app).get('/shipments?limit=abc').set(ctx.auth);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'invalid_limit' });
      expect(shipmentCalls(ctx.pool)).toHaveLength(0);
    });

    it('[characterisation] [B2.6] GET /shipments/abc queries with NaN and returns 404 not_found when no row', async () => {
      const ctx = await signedIn();
      const res = await request(ctx.app).get('/shipments/abc').set(ctx.auth);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'not_found' });
      const q = shipmentCalls(ctx.pool)[0];
      expect(Number.isNaN(q.params[0])).toBe(true);
    });

    it('[B2.7] a rate-limited user gets 429 rate_limited on GET /shipments/:id and the database is not queried', async () => {
      const ctx = await signedIn({ redis: makeRedis(120), poolOpts: { shipments: [shipmentRow()] } });
      const res = await request(ctx.app).get('/shipments/1').set(ctx.auth);
      expect(res.status).toBe(429);
      expect(res.body).toEqual({ error: 'rate_limited' });
      expect(shipmentCalls(ctx.pool)).toHaveLength(0);
    });

    it('[B2.7] a rate-limited user gets 429 rate_limited on cancel and no shipment query or update runs', async () => {
      const ctx = await signedIn({ redis: makeRedis(120), poolOpts: { shipments: [shipmentRow()] } });
      const res = await request(ctx.app).post('/shipments/1/cancel').set(ctx.auth);
      expect(res.status).toBe(429);
      expect(res.body).toEqual({ error: 'rate_limited' });
      expect(shipmentCalls(ctx.pool)).toHaveLength(0);
    });

    it('[characterisation] [B2.8] login with a non-string password and a known email returns 401 invalid_credentials', async () => {
      const user = await loginUser();
      const { app } = setup({ pool: makePool({ users: [user] }) });
      const res = await request(app).post('/auth/login').send({ email: user.email, password: 123 });
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'invalid_credentials' });
    });
  });
});
