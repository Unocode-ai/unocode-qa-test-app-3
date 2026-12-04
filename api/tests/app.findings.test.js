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
  describe('[B3.4] duplicate reference', () => {
    it.fails('F-9982931e [B3.4] unique violation (23505) on insert returns 409 reference_taken', async () => {
      const err = Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
      const ctx = await signedIn({ poolOpts: { insertError: err } });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const res = await request(ctx.app).post('/shipments').set(ctx.auth).send(validBody());
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: 'reference_taken' });
    });
  });

  describe('[B3.7] cancel', () => {
    it.fails('F-c5985158 [B3.7] cancelling a picked_up shipment returns 409 cannot_cancel', async () => {
      const ctx = await signedIn({ poolOpts: { shipments: [shipmentRow({ id: 5, status: 'picked_up' })] } });
      const res = await request(ctx.app).post('/shipments/5/cancel').set(ctx.auth);
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: 'cannot_cancel' });
      expect(ctx.pool.calls.some((c) => /^\s*update/.test(c.sql))).toBe(false);
    });
  });

  describe('[B3.8] list', () => {
    const listCall = (ctx) => ctx.pool.calls.find((c) => /from shipments where \(\$1/.test(c.sql));

    it.fails('F-d7d36452 [B3.8] GET /shipments?page=1 queries with offset 0', async () => {
      const ctx = await signedIn();
      const res = await request(ctx.app).get('/shipments?page=1').set(ctx.auth);
      expect(res.status).toBe(200);
      const [status, limit, offset] = listCall(ctx).params;
      expect(status).toBeNull();
      expect(limit).toBe(20);
      expect(offset).toBe(0);
    });

    it.fails('F-d7d36452 [B3.8] GET /shipments?page=2&limit=10 queries with offset 10', async () => {
      const ctx = await signedIn();
      await request(ctx.app).get('/shipments?page=2&limit=10').set(ctx.auth);
      expect(listCall(ctx).params).toEqual([null, 10, 10]);
    });
  });
});
