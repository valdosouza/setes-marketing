import type { Connection } from 'mysql2';
import { createPool, type Pool } from 'mysql2/promise';
import type { MarketingEnv } from '../config/env.js';

export type MarketingPool = Pool;

// O fuso, o isolamento e o modo estrito não dependem da configuração do servidor.
const sessao = "SET @@SESSION.time_zone = '+00:00', @@SESSION.transaction_isolation = 'REPEATABLE-READ', " +
  "@@SESSION.sql_mode = 'ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE," +
  "ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'";

export function createMarketingPool(env: MarketingEnv): MarketingPool {
  const pool = createPool({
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
  // O comando entra na fila da conexão antes do primeiro uso. Sem ele, a conexão é encerrada e o uso recebe o erro.
  pool.on('connection', (connection) => {
    const nova = connection as unknown as Connection & { stream: { destroy(): void } };
    nova.query(sessao, (error) => { if (error) nova.stream.destroy(); });
  });
  return pool;
}
