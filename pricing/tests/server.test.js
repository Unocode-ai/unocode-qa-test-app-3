import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import grpc from '@grpc/grpc-js';
import { createServer, loadPricing } from '../src/server.js';

const running = [];

async function start(pct) {
  const server = createServer(pct);
  const port = await new Promise((resolve, reject) => {
    server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (err, p) =>
      err ? reject(err) : resolve(p),
    );
  });
  const pkg = loadPricing();
  const client = new pkg.Pricing(`127.0.0.1:${port}`, grpc.credentials.createInsecure());
  running.push({ server, client });
  return client;
}

const call = (client, req) =>
  new Promise((resolve) => {
    client.Quote(req, (err, reply) => resolve({ err, reply }));
  });

afterEach(async () => {
  while (running.length) {
    const { server, client } = running.pop();
    client.close();
    server.forceShutdown();
  }
});

describe('pricing gRPC server', () => {
  it('[B2.1] quotes a zone A 1 kg standard parcel', async () => {
    const client = await start(12);
    const { err, reply } = await call(client, { zone: 'A', weightKg: 1, express: false });
    expect(err).toBeNull();
    expect(reply).toEqual({
      base: 5,
      weightCost: 1.2,
      heavyFee: 0,
      expressFee: 0,
      fuelSurcharge: 0.74,
      total: 6.94,
    });
  });

  it('[B2.2] rejects unknown zone D with INVALID_ARGUMENT mentioning the zone', async () => {
    const client = await start(12);
    const { err, reply } = await call(client, { zone: 'D', weightKg: 1, express: false });
    expect(reply).toBeUndefined();
    expect(err.code).toBe(grpc.status.INVALID_ARGUMENT);
    expect(err.code).toBe(3);
    expect(err.details.toLowerCase()).toContain('zone');
    expect(err.details).toContain('D');
  });

  it('[B2.2] rejects an empty zone with INVALID_ARGUMENT', async () => {
    const client = await start(12);
    const { err } = await call(client, { weightKg: 1, express: false });
    expect(err.code).toBe(grpc.status.INVALID_ARGUMENT);
  });

  it('[B2.3] rejects weight 0 with INVALID_ARGUMENT', async () => {
    const client = await start(12);
    const { err } = await call(client, { zone: 'A', weightKg: 0, express: false });
    expect(err.code).toBe(grpc.status.INVALID_ARGUMENT);
  });

  it('[B2.3] rejects weight 70.01 with INVALID_ARGUMENT', async () => {
    const client = await start(12);
    const { err } = await call(client, { zone: 'A', weightKg: 70.01, express: false });
    expect(err.code).toBe(grpc.status.INVALID_ARGUMENT);
  });

  it('[B2.3] rejects a negative weight with INVALID_ARGUMENT', async () => {
    const client = await start(12);
    const { err } = await call(client, { zone: 'A', weightKg: -5, express: false });
    expect(err.code).toBe(grpc.status.INVALID_ARGUMENT);
  });

  it('[B2.4] accepts the maximum weight 70 kg in zone C express', async () => {
    const client = await start(12);
    const { err, reply } = await call(client, { zone: 'C', weightKg: 70, express: true });
    expect(err).toBeNull();
    expect(reply.base).toBe(12);
    expect(reply.weightCost).toBe(84);
    expect(reply.heavyFee).toBe(15);
    expect(reply.expressFee).toBe(55.5);
    expect(reply.fuelSurcharge).toBe(19.98);
    expect(reply.total).toBe(186.48);
  });

  it('[B2.5] passes the express flag through; expressFee is 50% of the subtotal', async () => {
    const client = await start(12);
    const std = await call(client, { zone: 'B', weightKg: 10, express: false });
    const exp = await call(client, { zone: 'B', weightKg: 10, express: true });
    expect(std.err).toBeNull();
    expect(exp.err).toBeNull();
    const subtotal = std.reply.base + std.reply.weightCost + std.reply.heavyFee;
    expect(std.reply.expressFee).toBe(0);
    expect(exp.reply.expressFee).toBe(subtotal * 0.5);
    expect(exp.reply.expressFee).toBe(10);
    expect(exp.reply.total).toBeGreaterThan(std.reply.total);
  });

  it('[B2.6] applies the configured fuel surcharge percentage (0 means none)', async () => {
    const client = await start(0);
    const { err, reply } = await call(client, { zone: 'A', weightKg: 1, express: false });
    expect(err).toBeNull();
    expect(reply.fuelSurcharge).toBe(0);
    expect(reply.total).toBe(reply.base + reply.weightCost + reply.heavyFee + reply.expressFee);
    expect(reply.total).toBe(6.2);
  });

  it('[B2.6] a different percentage changes the surcharge', async () => {
    const client = await start(50);
    const { reply } = await call(client, { zone: 'A', weightKg: 1, express: false });
    expect(reply.fuelSurcharge).toBe(3.1);
    expect(reply.total).toBe(9.3);
  });
});

describe('pricing server entrypoint', () => {
  const SERVER = fileURLToPath(new URL('../src/server.js', import.meta.url));
  const children = [];

  afterEach(() => {
    while (children.length) children.pop().kill('SIGKILL');
  });

  const freePort = () =>
    new Promise((resolve, reject) => {
      const s = net.createServer();
      s.listen(0, '127.0.0.1', () => {
        const { port } = s.address();
        s.close(() => resolve(port));
      });
      s.on('error', reject);
    });

  const spawnServer = (env) => {
    const e = { ...process.env, ...env };
    for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
    const child = spawn(process.execPath, [SERVER], { env: e });
    children.push(child);
    const out = { stdout: '', stderr: '' };
    child.stdout.on('data', (d) => (out.stdout += d));
    child.stderr.on('data', (d) => (out.stderr += d));
    const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
    return { child, out, exited };
  };

  const waitFor = async (fn, ms = 10000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (fn()) return true;
      await new Promise((r) => setTimeout(r, 25));
    }
    return false;
  };

  for (const [label, value] of [
    ['unset', undefined],
    ['empty', ''],
    ['non-numeric', 'abc'],
  ]) {
    it(`[B2.6] exits with code 1 and a message when FUEL_SURCHARGE_PCT is ${label}`, async () => {
      const { out, exited } = spawnServer({ FUEL_SURCHARGE_PCT: value, PRICING_PORT: String(await freePort()) });
      const code = await exited;
      expect(code).toBe(1);
      expect(out.stderr).toContain('FUEL_SURCHARGE_PCT is required');
      expect(out.stdout).toBe('');
    });
  }

  it('[B2.6] starts when run directly, listens on PRICING_PORT and uses FUEL_SURCHARGE_PCT', async () => {
    const port = await freePort();
    const { child, out } = spawnServer({ FUEL_SURCHARGE_PCT: '50', PRICING_PORT: String(port) });
    expect(await waitFor(() => out.stdout.includes('pricing gRPC on'))).toBe(true);
    expect(child.exitCode).toBeNull();
    expect(out.stdout).toContain(`pricing gRPC on :${port}`);
    const pkg = loadPricing();
    const client = new pkg.Pricing(`127.0.0.1:${port}`, grpc.credentials.createInsecure());
    try {
      const { err, reply } = await call(client, { zone: 'A', weightKg: 1, express: false });
      expect(err).toBeNull();
      expect(reply.fuelSurcharge).toBe(3.1);
      expect(reply.total).toBe(9.3);
    } finally {
      client.close();
    }
  });

  it('[B2.6] accepts FUEL_SURCHARGE_PCT=0 when run directly', async () => {
    const port = await freePort();
    const { child, out } = spawnServer({ FUEL_SURCHARGE_PCT: '0', PRICING_PORT: String(port) });
    expect(await waitFor(() => out.stdout.includes('pricing gRPC on'))).toBe(true);
    expect(child.exitCode).toBeNull();
  });

  it('exits with code 1 when the port cannot be bound', async () => {
    const blocker = net.createServer();
    await new Promise((r) => blocker.listen(0, '::', r));
    const port = blocker.address().port;
    try {
      const { out, exited } = spawnServer({ FUEL_SURCHARGE_PCT: '12', PRICING_PORT: String(port) });
      const code = await exited;
      expect(code).toBe(1);
      expect(out.stdout).not.toContain('pricing gRPC on');
    } finally {
      blocker.close();
    }
  });

  it('does not start a server or exit when imported as a module', async () => {
    const child = spawn(
      process.execPath,
      ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(SERVER).href)}); console.log('imported');`],
      { env: { ...process.env, FUEL_SURCHARGE_PCT: undefined } },
    );
    children.push(child);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    const code = await new Promise((resolve) => child.on('exit', resolve));
    expect(code).toBe(0);
    expect(stdout.trim()).toBe('imported');
    expect(stderr).toBe('');
  });
});

describe('request defaults', () => {
  it('[B2.2] an omitted zone is reported as an empty zone name (proto defaults applied)', async () => {
    const client = await start(12);
    const { err } = await call(client, { weightKg: 1, express: false });
    expect(err.code).toBe(grpc.status.INVALID_ARGUMENT);
    expect(err.details).toBe('unknown zone ');
  });

  it('[B2.3] an omitted weight is rejected as invalid weight', async () => {
    const client = await start(12);
    const { err } = await call(client, { zone: 'A' });
    expect(err.code).toBe(grpc.status.INVALID_ARGUMENT);
    expect(err.details).toBe('weight must be more than 0 and at most 70 kg');
  });
});
