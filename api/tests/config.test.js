import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const validEnv = (over = {}) => ({
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'x'.repeat(32),
  PRICING_ADDR: 'localhost:50051',
  ADMIN_EMAIL: 'Admin@Example.com',
  ADMIN_PASSWORD: 'pw',
  APP_ENV: 'test',
  CORS_ORIGIN: 'https://a.com',
  MAX_SHIPMENTS_PER_DAY: '5',
  ...over,
});

describe('loadConfig', () => {
  it('[B4.1] throws an error listing a missing required variable', () => {
    const env = validEnv();
    delete env.REDIS_URL;
    expect(() => loadConfig(env)).toThrow(/REDIS_URL/);
  });

  it('[B4.1] lists every missing variable', () => {
    const env = validEnv();
    delete env.REDIS_URL;
    delete env.DATABASE_URL;
    expect(() => loadConfig(env)).toThrow(/DATABASE_URL.*REDIS_URL|REDIS_URL.*DATABASE_URL/);
  });

  it('[B4.1] treats a whitespace-only value as missing', () => {
    expect(() => loadConfig(validEnv({ REDIS_URL: '   ' }))).toThrow(/REDIS_URL/);
  });

  it('[B4.1] treats an empty value as missing', () => {
    expect(() => loadConfig(validEnv({ JWT_SECRET: '' }))).toThrow(/JWT_SECRET/);
  });

  it('[B4.2] rejects a 31-character JWT_SECRET', () => {
    expect(() => loadConfig(validEnv({ JWT_SECRET: 'x'.repeat(31) }))).toThrow(/JWT_SECRET/);
  });

  it('[B4.2] accepts a 32-character JWT_SECRET', () => {
    expect(loadConfig(validEnv({ JWT_SECRET: 'y'.repeat(32) })).jwtSecret).toBe('y'.repeat(32));
  });

  it('[B4.3] rejects an unknown APP_ENV', () => {
    expect(() => loadConfig(validEnv({ APP_ENV: 'staging' }))).toThrow(/APP_ENV/);
  });

  it.each(['development', 'test', 'production'])('[B4.3] accepts APP_ENV %s', (appEnv) => {
    expect(loadConfig(validEnv({ APP_ENV: appEnv })).appEnv).toBe(appEnv);
  });

  it.each(['0', '1.5', 'abc'])('[characterisation] [B4.4] rejects MAX_SHIPMENTS_PER_DAY %s', (v) => {
    expect(() => loadConfig(validEnv({ MAX_SHIPMENTS_PER_DAY: v }))).toThrow(/MAX_SHIPMENTS_PER_DAY/);
  });

  it('[characterisation] [B4.4] accepts MAX_SHIPMENTS_PER_DAY 1 as the number 1', () => {
    expect(loadConfig(validEnv({ MAX_SHIPMENTS_PER_DAY: '1' })).maxShipmentsPerDay).toBe(1);
  });

  it('[B4.5] splits CORS_ORIGIN, trims and removes trailing slashes', () => {
    const cfg = loadConfig(validEnv({ CORS_ORIGIN: 'https://a.com/, https://b.com' }));
    expect(cfg.corsOrigins).toEqual(['https://a.com', 'https://b.com']);
  });

  it('[B4.5] keeps "*" as an origin', () => {
    expect(loadConfig(validEnv({ CORS_ORIGIN: '*' })).corsOrigins).toEqual(['*']);
  });

  it('[B4.6] defaults port to 4000 and rateLimitPerMinute to 120', () => {
    const cfg = loadConfig(validEnv());
    expect(cfg.port).toBe(4000);
    expect(cfg.rateLimitPerMinute).toBe(120);
  });

  it('[B4.6] uses PORT and RATE_LIMIT_PER_MINUTE when set', () => {
    const cfg = loadConfig(validEnv({ PORT: '8080', RATE_LIMIT_PER_MINUTE: '30' }));
    expect(cfg.port).toBe(8080);
    expect(cfg.rateLimitPerMinute).toBe(30);
  });

  it('[B4.6] lowercases ADMIN_EMAIL', () => {
    expect(loadConfig(validEnv({ ADMIN_EMAIL: 'Admin@Example.COM' })).adminEmail).toBe('admin@example.com');
  });
});
