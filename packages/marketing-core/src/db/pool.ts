import mysql, { type Pool, type PoolOptions } from 'mysql2/promise';
import type { DbEnv } from '../env.js';

/** Opções comuns: datas sempre em UTC (D-M10), números grandes preservados. */
const BASE: PoolOptions = {
  timezone: 'Z',
  supportBigNumbers: true,
  bigNumberStrings: false,
  dateStrings: false,
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
};

export function createPoolFromEnv(env: DbEnv, extra: PoolOptions = {}): Pool {
  return mysql.createPool({
    ...BASE,
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_DATABASE,
    ...extra,
  });
}

/** Para testes e scripts: mysql://usuario:senha@host:porta/banco */
export function createPoolFromUrl(url: string, extra: PoolOptions = {}): Pool {
  return mysql.createPool({ ...BASE, uri: url, ...extra });
}

export function dbEnvFromUrl(url: string): DbEnv {
  const u = new URL(url);
  return {
    DB_HOST: u.hostname,
    DB_PORT: u.port ? Number(u.port) : 3306,
    DB_USER: decodeURIComponent(u.username),
    DB_PASSWORD: decodeURIComponent(u.password),
    DB_DATABASE: u.pathname.replace(/^\//, '') || 'marketing',
  };
}
