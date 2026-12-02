import { createPool, type Pool } from 'mysql2/promise';
import type { MarketingEnv } from '../config/env.js';

export type MarketingPool = Pool;

export function createMarketingPool(env: MarketingEnv): MarketingPool {
  return createPool({
    host: env.DB_HOST,
    port: env.DB_PORT,
    database: env.DB_DATABASE,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    charset: 'utf8mb4',
    timezone: 'Z',
    waitForConnections: true,
    connectionLimit: 5,
    multipleStatements: true
  });
}
