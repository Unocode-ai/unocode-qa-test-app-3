import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import grpc from '@grpc/grpc-js';
import protoLoader from '@grpc/proto-loader';
import { createPricingClient } from '../src/pricingClient.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const def = protoLoader.loadSync(path.join(here, '../../proto/pricing.proto'), { keepCase: false, longs: Number, defaults: true });
const pkg = grpc.loadPackageDefinition(def).fleetline.pricing;

const cleanups = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()();
});

async function startStub(handler) {
  const server = new grpc.Server();
  const received = [];
  server.addService(pkg.Pricing.service, {
    Quote: (call, cb) => {
      received.push(call.request);
      handler(call, cb);
    },
  });
  const port = await new Promise((resolve, reject) =>
    server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (err, p) => (err ? reject(err) : resolve(p))),
  );
  cleanups.push(() => new Promise((r) => server.tryShutdown(() => r())));
  return { addr: `127.0.0.1:${port}`, received };
}

function clientFor(addr) {
  const client = createPricingClient(addr);
  cleanups.push(() => {
    try {
      client.close();
    } catch {
      /* already closed */
    }
  });
  return client;
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });

const fullReply = { base: 10, weightCost: 2, heavyFee: 0, expressFee: 0, fuelSurcharge: 1.2, total: 13.2 };

describe('pricingClient', () => {
  it('[characterisation] [B3.1] resolves with numeric price fields and sends camelCase request fields', async () => {
    const stub = await startStub((_call, cb) => cb(null, fullReply));
    const client = clientFor(stub.addr);
    const reply = await client.quote({ zone: 'B', weightKg: 2, express: false });
    for (const k of ['total', 'base', 'weightCost', 'heavyFee', 'expressFee', 'fuelSurcharge']) {
      expect(typeof reply[k]).toBe('number');
    }
    expect(reply).toMatchObject(fullReply);
    expect(stub.received).toHaveLength(1);
    expect(stub.received[0]).toMatchObject({ zone: 'B', weightKg: 2, express: false });
  });

  it('[characterisation] [B3.2] rejects with code 3 and server message on INVALID_ARGUMENT', async () => {
    const stub = await startStub((_call, cb) =>
      cb({ code: grpc.status.INVALID_ARGUMENT, details: 'weight out of range' }),
    );
    const client = clientFor(stub.addr);
    const err = await client.quote({ zone: 'B', weightKg: 100, express: false }).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.code).toBe(3);
    expect(err.details).toBe('weight out of range');
  });

  it('[characterisation] [B3.3] rejects with UNAVAILABLE when nothing is listening, within the deadline', async () => {
    const port = await freePort();
    const client = clientFor(`127.0.0.1:${port}`);
    const started = Date.now();
    const err = await client.quote({ zone: 'A', weightKg: 1, express: false }).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.code).toBe(grpc.status.UNAVAILABLE);
    expect(Date.now() - started).toBeLessThan(5500);
  }, 10000);

  it('[characterisation] [B3.4] close() after a quote does not throw', async () => {
    const stub = await startStub((_call, cb) => cb(null, fullReply));
    const client = createPricingClient(stub.addr);
    await client.quote({ zone: 'B', weightKg: 2, express: true });
    expect(() => client.close()).not.toThrow();
  });

  it('[characterisation] [B3.5] missing reply fields come back as defaults (0)', async () => {
    const stub = await startStub((_call, cb) => cb(null, { total: 7 }));
    const client = clientFor(stub.addr);
    const reply = await client.quote({ zone: 'C', weightKg: 3, express: false });
    expect(reply).toEqual({ base: 0, weightCost: 0, heavyFee: 0, expressFee: 0, fuelSurcharge: 0, total: 7 });
  });
});
