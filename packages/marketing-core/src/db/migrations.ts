import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RowDataPacket } from 'mysql2';
import type { MarketingPool } from './pool.js';

export type Migration = {
  version: number;
  name: string;
  upPath: string;
  downPath: string;
};

type PartialMigration = {
  version: number;
  name: string;
  upPath?: string;
  downPath?: string;
};

type AppliedMigration = RowDataPacket & {
  version: number;
  name: string;
  checksum: string;
};

const migrationFile = /^(\d+)_([^.]+)\.(up|down)\.sql$/;

export async function listMigrations(directory: string): Promise<Migration[]> {
  const files = await readdir(directory);
  const byVersion = new Map<number, PartialMigration>();

  for (const file of files) {
    const match = migrationFile.exec(file);
    if (!match) continue;
    const versionText = match[1];
    const name = match[2];
    const direction = match[3];
    if (versionText === undefined || name === undefined || direction === undefined) continue;
    const version = Number(versionText);
    const current = byVersion.get(version) ?? { version, name };
    if (direction === 'up') current.upPath = join(directory, file);
    else current.downPath = join(directory, file);
    byVersion.set(version, current);
  }

  return [...byVersion.values()]
    .flatMap((migration) => migration.upPath !== undefined && migration.downPath !== undefined
      ? [{ version: migration.version, name: migration.name, upPath: migration.upPath, downPath: migration.downPath }]
      : [])
    .sort((left, right) => left.version - right.version);
}

async function ensureMigrationTable(pool: MarketingPool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS tb_schema_migration (
      version INT NOT NULL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      checksum CHAR(64) NOT NULL,
      applied_at DATETIME NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

async function appliedMigrations(pool: MarketingPool): Promise<AppliedMigration[]> {
  const [rows] = await pool.query<AppliedMigration[]>(
    'SELECT version, name, checksum FROM tb_schema_migration ORDER BY version'
  );
  return rows;
}

async function checksum(path: string): Promise<string> {
  const content = await readFile(path);
  return createHash('sha256').update(content).digest('hex');
}

export async function migrateUp(pool: MarketingPool, directory: string): Promise<number> {
  await ensureMigrationTable(pool);
  const migrations = await listMigrations(directory);
  const applied = await appliedMigrations(pool);
  let executed = 0;

  for (const migration of migrations) {
    const existing = applied.find((item) => item.version === migration.version);
    const migrationChecksum = await checksum(migration.upPath);
    if (existing) {
      if (existing.checksum !== migrationChecksum) {
        throw new Error(`checksum divergente na migração ${migration.version}`);
      }
      continue;
    }

    const sql = await readFile(migration.upPath, 'utf8');
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query(sql);
      await connection.query(
        'INSERT INTO tb_schema_migration (version, name, checksum, applied_at) VALUES (?, ?, ?, UTC_TIMESTAMP())',
        [migration.version, migration.name, migrationChecksum]
      );
      await connection.commit();
      executed += 1;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  return executed;
}

export async function migrateDown(
  pool: MarketingPool,
  directory: string,
  all = false
): Promise<number> {
  await ensureMigrationTable(pool);
  const migrations = await listMigrations(directory);
  const applied = (await appliedMigrations(pool)).sort((left, right) => right.version - left.version);
  const targets = all ? applied : applied.slice(0, 1);

  for (const item of targets) {
    const migration = migrations.find((candidate) => candidate.version === item.version);
    if (!migration) throw new Error(`arquivo da migração ${item.version} não encontrado`);
    const sql = await readFile(migration.downPath, 'utf8');
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query(sql);
      await connection.query('DELETE FROM tb_schema_migration WHERE version = ?', [item.version]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  if (all) await pool.query('DROP TABLE IF EXISTS tb_schema_migration');
  return targets.length;
}
