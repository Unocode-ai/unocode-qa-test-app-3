import { describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { readdirSync } from 'node:fs';
import { createPool, migrate, seedAdmin } from '../src/db.js';

const fakePool = () => ({ query: vi.fn().mockResolvedValue({ rows: [] }) });

describe('seedAdmin', () => {
  it('[B1.1] [characterisation] runs one upsert query with [email, hash]', async () => {
    const pool = fakePool();
    await seedAdmin(pool, 'ops@x.io', 'secret-pw');
    expect(pool.query).toHaveBeenCalledTimes(1);
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toMatch(/INSERT INTO users/);
    expect(sql).toMatch(/ON CONFLICT \(email\) DO UPDATE/);
    expect(params).toHaveLength(2);
    expect(params[0]).toBe('ops@x.io');
    expect(typeof params[1]).toBe('string');
  });

  it('[B1.2] stores a bcrypt hash, not the plaintext password', async () => {
    const pool = fakePool();
    await seedAdmin(pool, 'ops@x.io', 'secret-pw');
    const hash = pool.query.mock.calls[0][1][1];
    expect(hash).not.toBe('secret-pw');
    expect(await bcrypt.compare('secret-pw', hash)).toBe(true);
    expect(await bcrypt.compare('other-pw', hash)).toBe(false);
  });

  it('[B1.3] upserts again with the new hash when the password changes', async () => {
    const pool = fakePool();
    await seedAdmin(pool, 'ops@x.io', 'old-pw');
    await seedAdmin(pool, 'ops@x.io', 'new-pw');
    expect(pool.query).toHaveBeenCalledTimes(2);
    const [first, second] = pool.query.mock.calls;
    expect(second[0]).toMatch(/ON CONFLICT \(email\) DO UPDATE SET password_hash/);
    expect(second[1][0]).toBe('ops@x.io');
    expect(second[1][1]).not.toBe(first[1][1]);
    expect(await bcrypt.compare('new-pw', second[1][1])).toBe(true);
    expect(await bcrypt.compare('old-pw', second[1][1])).toBe(false);
  });
});

describe('seedAdmin details', () => {
  it('hashes with bcrypt cost factor 10', async () => {
    const pool = fakePool();
    await seedAdmin(pool, 'ops@x.io', 'secret-pw');
    const hash = pool.query.mock.calls[0][1][1];
    expect(bcrypt.getRounds(hash)).toBe(10);
  });

  it('inserts email into $1 and hash into $2 exactly', async () => {
    const pool = fakePool();
    await seedAdmin(pool, 'ops@x.io', 'secret-pw');
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toMatch(/\(email, password_hash\) VALUES \(\$1, \$2\)/);
    expect(sql).not.toMatch(/\$3/);
    expect(params).toHaveLength(2);
  });
});

describe('migrate', () => {
  it('[B1.4] [characterisation] runs one query per .sql file with the file SQL', async () => {
    const pool = fakePool();
    const files = readdirSync(new URL('../migrations', import.meta.url)).filter((f) => f.endsWith('.sql'));
    await migrate(pool);
    expect(pool.query).toHaveBeenCalledTimes(files.length);
    const sql = pool.query.mock.calls.map((c) => c[0]).join('\n');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS users');
    expect(sql).toContain('shipments');
  });

  it('[B1.5] [characterisation] rejects with the same error when a query fails', async () => {
    const err = new Error('boom');
    const pool = { query: vi.fn().mockRejectedValue(err) };
    await expect(migrate(pool)).rejects.toBe(err);
  });
});

describe('createPool', () => {
  it('[B1.6] [characterisation] returns a pool with query and end without connecting', async () => {
    const pool = createPool('postgres://u:p@localhost:5432/db');
    try {
      expect(typeof pool.query).toBe('function');
      expect(typeof pool.end).toBe('function');
    } finally {
      await pool.end();
    }
  });

  it('configures the pool with the url and a max of 10 connections', async () => {
    const pool = createPool('postgres://u:p@localhost:5432/db');
    try {
      expect(pool.options.max).toBe(10);
      expect(pool.options.connectionString).toBe('postgres://u:p@localhost:5432/db');
    } finally {
      await pool.end();
    }
  });
});
