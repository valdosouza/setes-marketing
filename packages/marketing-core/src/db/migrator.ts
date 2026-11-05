import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import mysql from 'mysql2/promise';
import type { DbEnv } from '../env.js';

/**
 * Migrações SQL versionadas: db/migrations/NNNN_nome.up.sql + NNNN_nome.down.sql.
 * Atenção: no MySQL, DDL não é transacional — se uma migração falhar no meio,
 * o down correspondente precisa ser idempotente (DROP ... IF EXISTS).
 */
export interface Migration {
  version: number;
  name: string;
  up: string;
  down: string;
  checksum: string;
}

export interface AppliedMigration {
  version: number;
  name: string;
  checksum: string;
  applied_at: Date;
}

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

const FILE_RE = /^(\d{4})_([a-z0-9_]+)\.(up|down)\.sql$/;

export function loadMigrations(dir: string): Migration[] {
  const byVersion = new Map<number, Partial<Migration> & { files: Set<string> }>();
  for (const file of readdirSync(dir).sort()) {
    const m = FILE_RE.exec(file);
    if (!m) continue;
    const version = Number(m[1]);
    const name = m[2]!;
    const kind = m[3] as 'up' | 'down';
    const entry = byVersion.get(version) ?? { version, name, files: new Set<string>() };
    if (entry.name !== name) {
      throw new MigrationError(`Versão ${m[1]} usada por dois nomes: ${entry.name} e ${name}`);
    }
    entry[kind] = readFileSync(join(dir, file), 'utf8');
    entry.files.add(kind);
    byVersion.set(version, entry);
  }
  const list = [...byVersion.values()].sort((a, b) => a.version! - b.version!);
  return list.map((e) => {
    if (!e.up || !e.down) {
      throw new MigrationError(`Migração ${String(e.version).padStart(4, '0')}_${e.name} precisa de .up.sql e .down.sql`);
    }
    return {
      version: e.version!,
      name: e.name!,
      up: e.up,
      down: e.down,
      checksum: createHash('sha256').update(e.up).digest('hex'),
    };
  });
}

async function connect(env: DbEnv, withDatabase = true) {
  return mysql.createConnection({
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: withDatabase ? env.DB_DATABASE : undefined,
    multipleStatements: true,
    timezone: 'Z',
    charset: 'utf8mb4',
  });
}

const CONTROL_TABLE = `
CREATE TABLE IF NOT EXISTS tb_schema_migration (
  version    INT          NOT NULL PRIMARY KEY,
  name       VARCHAR(100) NOT NULL,
  checksum   CHAR(64)     NOT NULL,
  applied_at DATETIME     NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

export class Migrator {
  constructor(
    private readonly env: DbEnv,
    private readonly dir: string,
    private readonly log: (msg: string) => void = () => {},
  ) {}

  /** Cria o banco se não existir (exige privilégio de CREATE). */
  async ensureDatabase(): Promise<void> {
    const conn = await connect(this.env, false);
    try {
      await conn.query(
        `CREATE DATABASE IF NOT EXISTS \`${this.env.DB_DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      );
    } finally {
      await conn.end();
    }
  }

  async applied(): Promise<AppliedMigration[]> {
    const conn = await connect(this.env);
    try {
      await conn.query(CONTROL_TABLE);
      const [rows] = await conn.query('SELECT version, name, checksum, applied_at FROM tb_schema_migration ORDER BY version');
      return rows as AppliedMigration[];
    } finally {
      await conn.end();
    }
  }

  async status(): Promise<{ migration: Migration; applied: boolean; changed: boolean }[]> {
    const all = loadMigrations(this.dir);
    const applied = new Map((await this.applied()).map((a) => [a.version, a]));
    return all.map((m) => {
      const a = applied.get(m.version);
      return { migration: m, applied: !!a, changed: !!a && a.checksum !== m.checksum };
    });
  }

  /** Aplica as pendentes, em ordem. Recusa se uma migração já aplicada foi alterada. */
  async up(): Promise<number[]> {
    const st = await this.status();
    const changed = st.filter((s) => s.changed);
    if (changed.length) {
      throw new MigrationError(
        `Migração já aplicada foi alterada: ${changed.map((c) => c.migration.version).join(', ')}. Crie uma nova migração em vez de editar.`,
      );
    }
    const pending = st.filter((s) => !s.applied).map((s) => s.migration);
    const done: number[] = [];
    const conn = await connect(this.env);
    try {
      for (const m of pending) {
        this.log(`↑ ${String(m.version).padStart(4, '0')}_${m.name}`);
        await conn.query(m.up);
        await conn.query('INSERT INTO tb_schema_migration (version, name, checksum, applied_at) VALUES (?, ?, ?, UTC_TIMESTAMP())', [
          m.version,
          m.name,
          m.checksum,
        ]);
        done.push(m.version);
      }
    } finally {
      await conn.end();
    }
    return done;
  }

  /** Reverte as `steps` últimas migrações aplicadas (padrão 1; Infinity = todas). */
  async down(steps = 1): Promise<number[]> {
    const all = new Map(loadMigrations(this.dir).map((m) => [m.version, m]));
    const applied = (await this.applied()).sort((a, b) => b.version - a.version).slice(0, steps);
    const done: number[] = [];
    const conn = await connect(this.env);
    try {
      for (const a of applied) {
        const m = all.get(a.version);
        if (!m) throw new MigrationError(`Arquivo da migração ${a.version} não encontrado para reverter`);
        this.log(`↓ ${String(m.version).padStart(4, '0')}_${m.name}`);
        await conn.query(m.down);
        await conn.query('DELETE FROM tb_schema_migration WHERE version = ?', [m.version]);
        done.push(m.version);
      }
    } finally {
      await conn.end();
    }
    return done;
  }
}
