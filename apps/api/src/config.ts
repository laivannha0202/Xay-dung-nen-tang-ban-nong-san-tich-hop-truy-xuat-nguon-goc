import { existsSync } from 'node:fs'

// Dev convenience: .env is optional; deployments pass real env vars.
if (existsSync('.env')) process.loadEnvFile('.env')

export const config = {
  port: Number(process.env.PORT ?? 4000),
  host: process.env.HOST ?? '0.0.0.0',
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://agri:agri@127.0.0.1:5544/agrimarket',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-only-secret-change-in-production-0123456789',
  publicWebUrl: process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000',
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:3000,http://localhost:3001,http://localhost:8081,http://localhost:19006')
    .split(',').map((origin) => origin.trim()),
  trustedProxies: process.env.TRUSTED_PROXIES?.split(',').map((proxy) => proxy.trim()).filter(Boolean) ?? [],
  isProd: process.env.NODE_ENV === 'production',
}

if (config.isProd) {
  if (config.jwtSecret.length < 32 || config.jwtSecret.startsWith('dev-only')) {
    throw new Error('JWT_SECRET must be at least 32 characters and configured for production')
  }
  const database = process.env.DATABASE_URL && URL.parse(process.env.DATABASE_URL)
  if (!database || !['postgres:', 'postgresql:'].includes(database.protocol) || database.password === 'agri') {
    throw new Error('DATABASE_URL must be explicitly configured for production')
  }
  const publicWeb = URL.parse(config.publicWebUrl)
  if (!publicWeb || publicWeb.protocol !== 'https:' || publicWeb.origin !== config.publicWebUrl) {
    throw new Error('PUBLIC_WEB_URL must be an HTTPS origin in production')
  }
  if (config.corsOrigins.some((origin) => !origin.startsWith('https://') || URL.parse(origin)?.origin !== origin)) {
    throw new Error('CORS_ORIGINS must list HTTPS origins in production')
  }
}
