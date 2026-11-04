import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AdminError,
  encryptSecret,
  MigrationError,
  Migrator,
  MIGRATIONS_DIR,
  seedTenant,
  sha256Hex,
  TENANT_TABLES,
  TenantAdminService,
  TenantConfigError,
  TenantConfigRepository,
  TenantContext,
  TenantTokenRepository,
} from '../src/index.js';
import { hasDb, MASTER_KEY_TEST, resetSchema, SEED_FILE, seedConfig, testEnv, testPool } from './helpers.js';

const EXPECTED_TABLES = [
  'mk_aprovacao', 'mk_canal_vinculo', 'mk_conexao', 'mk_decisao_log', 'mk_ideia', 'mk_post', 'mk_post_ideia',
  'mk_semana', 'mk_tenant', 'mk_tenant_config', 'mk_tenant_token', 'mk_uso',
];

async function tables(pool: Pool): Promise<string[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name LIKE 'mk\\_%' ORDER BY table_name`,
  );
  return rows.map((r) => r.t as string).filter((t) => t !== 'mk_schema_migration');
}

async function count(pool: Pool, table: string, where = '1=1', params: unknown[] = []): Promise<number> {
  const [rows] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM \`${table}\` WHERE ${where}`, params);
  return Number(rows[0]!.n);
}

describe.skipIf(!hasDb)('integração MySQL', () => {
  let pool: Pool;
  const fixedNow = new Date('2026-11-04T19:00:00Z');

  beforeAll(async () => {
    await resetSchema();
    pool = testPool();
  });
  afterAll(async () => {
    await pool?.end();
  });

  // -------------------------------------------------------------- migrações
  describe('migrações', () => {
    it('sobem, descem e sobem de novo', async () => {
      const m = new Migrator(testEnv(), MIGRATIONS_DIR);
      expect(await tables(pool)).toEqual(EXPECTED_TABLES);
      expect((await m.status()).every((s) => s.applied && !s.changed)).toBe(true);

      expect(await m.down(Number.POSITIVE_INFINITY)).toEqual([1]);
      expect(await tables(pool)).toEqual([]);

      expect(await m.up()).toEqual([1]);
      expect(await tables(pool)).toEqual(EXPECTED_TABLES);
      expect(await m.up()).toEqual([]); // idempotente
    });

    it('recusa subir se uma migração aplicada foi editada', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'mig-'));
      cpSync(MIGRATIONS_DIR, dir, { recursive: true });
      writeFileSync(join(dir, '0001_fundacao.up.sql'), '-- editada\nSELECT 1;');
      await expect(new Migrator(testEnv(), dir).up()).rejects.toThrow(MigrationError);
    });

    it('todas as tabelas com tenant_id estão na lista de exportação/exclusão LGPD', async () => {
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT table_name AS t FROM information_schema.columns
          WHERE table_schema = DATABASE() AND column_name = 'tenant_id'`,
      );
      const comTenant = rows.map((r) => r.t as string).sort();
      const listadas = TENANT_TABLES.filter((x) => x.column === 'tenant_id').map((x) => x.table as string).sort();
      expect(listadas).toEqual(comTenant);
      expect(TENANT_TABLES.map((x) => x.table).sort()).toEqual(EXPECTED_TABLES);
    });
  });

  // -------------------------------------------------------------- seed e admin
  describe('tenants', () => {
    let admin: TenantAdminService;

    beforeEach(async () => {
      await resetSchema();
      admin = new TenantAdminService(pool, () => fixedNow);
    });

    it('seed cria a Setes como tenant 1 e é idempotente', async () => {
      const r1 = await seedTenant(pool, SEED_FILE);
      expect(r1.created).toBe(true);
      expect(r1.tenant).toMatchObject({ id: 1, slug: 'setes', status: 'ativo', plano: 'interno', fuso: 'America/Sao_Paulo' });

      const r2 = await seedTenant(pool, SEED_FILE);
      expect(r2.created).toBe(false);
      expect(await count(pool, 'mk_tenant')).toBe(1);
      expect(await count(pool, 'mk_tenant_config')).toBe(1);

      const active = await new TenantConfigRepository(pool, TenantContext.of(1)).getActive();
      expect(active?.versao).toBe(1);
      expect(active?.config.marca.nome).toBe('Setes Gestão Computacional');
    });

    it('config inválida não cria nada', async () => {
      const cfg = seedConfig() as { pilares: { peso_percentual: number }[] };
      cfg.pilares[0]!.peso_percentual = 99;
      await expect(admin.create({ nome: 'X', slug: 'x', config: cfg })).rejects.toThrow(TenantConfigError);
      expect(await count(pool, 'mk_tenant')).toBe(0);
      expect(await count(pool, 'mk_tenant_config')).toBe(0);
    });

    it('recusa slug inválido e repetido', async () => {
      await expect(admin.create({ nome: 'X', slug: 'Com Espaço', config: seedConfig() })).rejects.toThrow(AdminError);
      await admin.create({ nome: 'GG', slug: 'gg-escapamentos', config: seedConfig() });
      await expect(admin.create({ nome: 'GG', slug: 'gg-escapamentos', config: seedConfig() })).rejects.toThrow(AdminError);
    });

    it('nova versão de config desativa a anterior', async () => {
      await seedTenant(pool, SEED_FILE);
      const cfg = seedConfig() as { marca: { descricao_curta: string } };
      cfg.marca.descricao_curta = 'Nova descrição';
      expect(await admin.updateConfig('setes', cfg)).toBe(2);
      expect(await count(pool, 'mk_tenant_config', "tenant_id = 1 AND ativa = 'S'")).toBe(1);
      const active = await new TenantConfigRepository(pool, TenantContext.of(1)).getActive();
      expect(active?.versao).toBe(2);
      expect(active?.config.marca.descricao_curta).toBe('Nova descrição');
    });

    it('código de vínculo: só o hash vai ao banco, vale 24 h', async () => {
      await seedTenant(pool, SEED_FILE);
      const { codigo, expiraEm } = await admin.linkCode('setes');
      expect(expiraEm.toISOString()).toBe('2026-11-05T19:00:00.000Z');
      const [rows] = await pool.query<RowDataPacket[]>('SELECT * FROM mk_canal_vinculo');
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain(codigo);
      expect(rows[0]).toMatchObject({ tenant_id: 1, canal: 'telegram', papel: 'aprovador', chat_id: null, codigo_hash: sha256Hex(codigo) });
    });

    it('token do MCP resolve só para o próprio tenant e para de valer se revogado ou suspenso', async () => {
      await seedTenant(pool, SEED_FILE);
      await admin.create({ nome: 'GG Escapamentos', slug: 'gg-escapamentos', config: seedConfig() });

      const setes = await admin.mcpToken('setes', 'Claude Desktop');
      const gg = await admin.mcpToken('gg-escapamentos');
      expect((await admin.resolveToken(setes.token))?.tenantId).toBe(1);
      expect((await admin.resolveToken(gg.token))?.tenantId).toBe(2);
      expect(await admin.resolveToken('smk_inexistente')).toBeNull();

      const [rows] = await pool.query<RowDataPacket[]>('SELECT token_hash FROM mk_tenant_token');
      expect(JSON.stringify(rows)).not.toContain(setes.token);

      await admin.setStatus('gg-escapamentos', 'suspenso');
      expect(await admin.resolveToken(gg.token)).toBeNull();
      await expect(admin.mcpToken('gg-escapamentos')).rejects.toThrow(AdminError);
      await expect(admin.linkCode('gg-escapamentos')).rejects.toThrow(AdminError);

      // Revogar pelo contexto de outro tenant não tem efeito.
      expect(await new TenantTokenRepository(pool, TenantContext.of(2)).revoke(setes.id)).toBe(false);
      expect((await admin.resolveToken(setes.token))?.tenantId).toBe(1);
      expect(await new TenantTokenRepository(pool, TenantContext.of(1)).revoke(setes.id)).toBe(true);
      expect(await admin.resolveToken(setes.token)).toBeNull();
    });

    it('configuração de um tenant não aparece no contexto do outro', async () => {
      await seedTenant(pool, SEED_FILE);
      const cfg = seedConfig() as { marca: { nome: string } };
      cfg.marca.nome = 'GG Escapamentos';
      await admin.create({ nome: 'GG Escapamentos', slug: 'gg-escapamentos', config: cfg });
      expect((await new TenantConfigRepository(pool, TenantContext.of(1)).getActive())?.config.marca.nome).toBe(
        'Setes Gestão Computacional',
      );
      expect((await new TenantConfigRepository(pool, TenantContext.of(2)).getActive())?.config.marca.nome).toBe('GG Escapamentos');
      expect(await new TenantConfigRepository(pool, TenantContext.of(3)).getActive()).toBeNull();
    });

    it('exportação LGPD traz os dados e omite segredos', async () => {
      await seedTenant(pool, SEED_FILE);
      await admin.linkCode('setes');
      await admin.mcpToken('setes');
      await pool.execute(
        `INSERT INTO mk_conexao (tenant_id, provedor, credencial_enc, atualizada_em) VALUES (1, 'instagram', ?, ?)`,
        [encryptSecret('token-real', MASTER_KEY_TEST, 'tenant:1:instagram'), fixedNow],
      );
      const data = await admin.export('setes');
      expect(data.tenant.slug).toBe('setes');
      expect(data.tabelas.mk_tenant_config).toHaveLength(1);
      expect(data.tabelas.mk_conexao).toEqual([expect.objectContaining({ credencial_enc: '[omitido]' })]);
      expect(data.tabelas.mk_tenant_token).toEqual([expect.objectContaining({ token_hash: '[omitido]' })]);
      expect(data.tabelas.mk_canal_vinculo).toEqual([expect.objectContaining({ codigo_hash: '[omitido]' })]);
      expect(Object.keys(data.tabelas).sort()).toEqual(EXPECTED_TABLES);
    });

    it('exclusão LGPD exige o slug e apaga só o tenant pedido', async () => {
      await seedTenant(pool, SEED_FILE);
      await admin.create({ nome: 'GG Escapamentos', slug: 'gg-escapamentos', config: seedConfig() });
      await admin.linkCode('gg-escapamentos');
      await admin.mcpToken('gg-escapamentos');
      await admin.mcpToken('setes');

      await expect(admin.purge('gg-escapamentos', 'setes')).rejects.toThrow(AdminError);
      expect(await count(pool, 'mk_tenant')).toBe(2);

      const r = await admin.purge('gg-escapamentos', 'gg-escapamentos');
      expect(r.tenantId).toBe(2);
      for (const { table, column } of TENANT_TABLES) {
        expect(await count(pool, table, `\`${column}\` = 2`)).toBe(0);
      }
      expect(await count(pool, 'mk_tenant', 'id = 1')).toBe(1);
      expect(await count(pool, 'mk_tenant_token', 'tenant_id = 1')).toBe(1);
      expect(await count(pool, 'mk_tenant_config', 'tenant_id = 1')).toBe(1);
    });
  });
});
