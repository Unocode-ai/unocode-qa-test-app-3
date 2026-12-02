/** All configuration comes from the environment. A missing required value stops the process at start-up. */
const REQUIRED = ['DATABASE_URL', 'REDIS_URL', 'JWT_SECRET', 'PRICING_ADDR', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'];

export function loadConfig(env = process.env) {
  const missing = REQUIRED.filter((k) => !env[k] || !String(env[k]).trim());
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  if (env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  return {
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
    jwtSecret: env.JWT_SECRET,
    pricingAddr: env.PRICING_ADDR,
    adminEmail: env.ADMIN_EMAIL.toLowerCase(),
    adminPassword: env.ADMIN_PASSWORD,
    port: Number(env.PORT ?? 4000),
    rateLimitPerMinute: Number(env.RATE_LIMIT_PER_MINUTE ?? 120),
  };
}
