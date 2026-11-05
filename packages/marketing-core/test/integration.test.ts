import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AdminError,
  AUTO_INCREMENT_TABLES,
  encryptSecret,
  MigrationError,
  Migrator,
  MIGRATIONS_DIR,
  seedTenant,
  sha256Hex,
  SYSTEM_COLUMNS,
  TENANT_TABLES,
  TenantAdminService,
  TenantConfigError,
  TenantConfigRepository,
  TenantContext,
  TenantTokenRepository,
  withTransaction,
  type TenantTableDef,
} from '../src/index.js';
import { hasDb, MASTER_KEY_TEST, resetSchema, SEED_FILE, seedConfig, testEnv, testPool } from './helpers.js';

const EXPECTED_TABLES = [
  'tb_approval', 'tb_channel_link', 'tb_connection', 'tb_decision_log', 'tb_idea', 'tb_post', 'tb_post_has_idea',
  'tb_tenant', 'tb_tenant_config', 'tb_tenant_token', 'tb_usage', 'tb_week',
];

async function tables(pool: Pool): Promise<string[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name`,
  );
  return rows.map((r) => r.t as string).filter((t) => t !== 'tb_schema_migration');
}

interface ColInfo {
  t: string;
  c: string;
  nullable: string;
  extra: string;
}

async function columns(pool: Pool): Promise<ColInfo[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT table_name AS t, column_name AS c, is_nullable AS nullable, extra
       FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name <> 'tb_schema_migration'`,
  );
  return rows as ColInfo[];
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
  });

  // -------------------------------------------------------------- cercas do padrão da casa
  describe('padrão de banco (D-M20, D-M21, D-M23)', () => {
    it('D-M20: toda tabela é tb_ e tem created_at, updated_at e deleted', async () => {
      const cols = await columns(pool);
      for (const t of await tables(pool)) {
        expect(t).toMatch(/^tb_[a-z_]+$/);
        const own = cols.filter((c) => c.t === t).map((c) => c.c);
        expect(own, t).toEqual(expect.arrayContaining(['created_at', 'updated_at', 'deleted']));
      }
    });

    it('D-M21: AUTO_INCREMENT só nas duas tabelas de log da exceção', async () => {
      const auto = (await columns(pool)).filter((c) => /auto_increment/i.test(c.extra)).map((c) => c.t).sort();
      expect(auto).toEqual([...AUTO_INCREMENT_TABLES].sort());
    });

    it('D-M23: toda tabela com tb_tenant_id está na lista LGPD', async () => {
      const comTenant = [...new Set((await columns(pool)).filter((c) => c.c === 'tb_tenant_id').map((c) => c.t))].sort();
      const listadas = TENANT_TABLES.filter((x) => x.column === 'tb_tenant_id').map((x) => x.table as string).sort();
      expect(listadas).toEqual(comTenant);
      expect(TENANT_TABLES.map((x) => x.table).sort()).toEqual(EXPECTED_TABLES);
    });

    it('D-M23: toda coluna está classificada (anonimiza ou fica), e quem vira NULL aceita NULL', async () => {
      const cols = await columns(pool);
      for (const def of TENANT_TABLES as readonly TenantTableDef[]) {
        const own = cols.filter((c) => c.t === def.table);
        const semSistema = own.map((c) => c.c).filter((c) => !(SYSTEM_COLUMNS as readonly string[]).includes(c)).sort();
        expect(Object.keys(def.columns).sort(), `classificação de ${def.table}`).toEqual(semSistema);
        for (const [col, rule] of Object.entries(def.columns)) {
          if (rule === 'NULL') expect(own.find((c) => c.c === col)?.nullable, `${def.table}.${col}`).toBe('YES');
        }
      }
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
      expect(r1.tenant).toMatchObject({ id: 1, slug: 'setes', status: 'ativo', plan: 'interno', time_zone: 'America/Sao_Paulo' });

      const r2 = await seedTenant(pool, SEED_FILE);
      expect(r2.created).toBe(false);
      expect(await count(pool, 'tb_tenant')).toBe(1);
      expect(await count(pool, 'tb_tenant_config')).toBe(1);

      const active = await new TenantConfigRepository(pool, TenantContext.of(1)).getActive();
      expect(active?.versao).toBe(1);
      expect(active?.config.marca.nome).toBe('Setes Gestão Computacional');
    });

    it('o sistema numera o tenant novo (D-M21): MAX + 1', async () => {
      await seedTenant(pool, SEED_FILE);
      const gg = await admin.create({ nome: 'GG Escapamentos', slug: 'gg-escapamentos', config: seedConfig() });
      expect(gg.id).toBe(2);
    });

    it('config inválida não cria nada', async () => {
      const cfg = seedConfig() as { pilares: { peso_percentual: number }[] };
      cfg.pilares[0]!.peso_percentual = 99;
      await expect(admin.create({ nome: 'X', slug: 'x', config: cfg })).rejects.toThrow(TenantConfigError);
      expect(await count(pool, 'tb_tenant')).toBe(0);
      expect(await count(pool, 'tb_tenant_config')).toBe(0);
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
      expect(await count(pool, 'tb_tenant_config', "tb_tenant_id = 1 AND active = 'S'")).toBe(1);
      const active = await new TenantConfigRepository(pool, TenantContext.of(1)).getActive();
      expect(active?.versao).toBe(2);
      expect(active?.config.marca.descricao_curta).toBe('Nova descrição');
    });

    it('código de vínculo: só o hash vai ao banco, vale 24 h', async () => {
      await seedTenant(pool, SEED_FILE);
      const { codigo, expiraEm } = await admin.linkCode('setes');
      expect(expiraEm.toISOString()).toBe('2026-11-05T19:00:00.000Z');
      const [rows] = await pool.query<RowDataPacket[]>('SELECT * FROM tb_channel_link');
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain(codigo);
      expect(rows[0]).toMatchObject({
        tb_tenant_id: 1, id: 1, channel: 'telegram', role: 'aprovador', chat_id: null, code_hash: sha256Hex(codigo),
      });
    });

    it('D-M21: o número é por cliente e não se repete sob concorrência', async () => {
      await seedTenant(pool, SEED_FILE);
      await admin.create({ nome: 'GG Escapamentos', slug: 'gg-escapamentos', config: seedConfig() });
      const juntos = await Promise.all([
        ...Array.from({ length: 6 }, (_, i) => admin.mcpToken('setes', `máquina ${i}`)),
        ...Array.from({ length: 4 }, () => admin.mcpToken('gg-escapamentos')),
      ]);
      const setes = juntos.slice(0, 6).map((r) => r.id).sort((a, b) => a - b);
      const gg = juntos.slice(6).map((r) => r.id).sort((a, b) => a - b);
      expect(setes).toEqual([1, 2, 3, 4, 5, 6]);
      expect(gg).toEqual([1, 2, 3, 4]);
    });

    it('cunhar número para tenant inexistente é recusado (a trava exige a linha)', async () => {
      await expect(
        withTransaction(pool, (conn) => new TenantTokenRepository(conn, TenantContext.of(99)).create({ uso: 'mcp', now: fixedNow })),
      ).rejects.toThrow(/não existe/);
      expect(await count(pool, 'tb_tenant_token')).toBe(0);
    });

    it('token do MCP resolve só para o próprio tenant e para de valer se revogado ou suspenso', async () => {
      await seedTenant(pool, SEED_FILE);
      await admin.create({ nome: 'GG Escapamentos', slug: 'gg-escapamentos', config: seedConfig() });

      const setes = await admin.mcpToken('setes', 'Claude Desktop');
      const gg = await admin.mcpToken('gg-escapamentos');
      expect(setes.id).toBe(1);
      expect(gg.id).toBe(1); // numeração por cliente
      expect((await admin.resolveToken(setes.token))?.tenantId).toBe(1);
      expect((await admin.resolveToken(gg.token))?.tenantId).toBe(2);
      expect(await admin.resolveToken('smk_inexistente')).toBeNull();

      const [rows] = await pool.query<RowDataPacket[]>('SELECT token_hash FROM tb_tenant_token');
      expect(JSON.stringify(rows)).not.toContain(setes.token);

      await admin.setStatus('gg-escapamentos', 'suspenso');
      expect(await admin.resolveToken(gg.token)).toBeNull();
      await expect(admin.mcpToken('gg-escapamentos')).rejects.toThrow(AdminError);
      await expect(admin.linkCode('gg-escapamentos')).rejects.toThrow(AdminError);

      // O mesmo número (#1) no contexto de outro tenant revoga só o token DELE.
      await admin.setStatus('gg-escapamentos', 'ativo');
      const conn = await pool.getConnection();
      try {
        expect(await new TenantTokenRepository(conn, TenantContext.of(2)).revoke(setes.id, fixedNow)).toBe(true);
        expect((await admin.resolveToken(setes.token))?.tenantId).toBe(1);
        expect(await admin.resolveToken(gg.token)).toBeNull();
        expect(await new TenantTokenRepository(conn, TenantContext.of(1)).revoke(setes.id, fixedNow)).toBe(true);
        expect(await new TenantTokenRepository(conn, TenantContext.of(1)).revoke(setes.id, fixedNow)).toBe(false);
      } finally {
        conn.release();
      }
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
        `INSERT INTO tb_connection (tb_tenant_id, id, provider, credential_enc, created_at, updated_at) VALUES (1, 1, 'instagram', ?, ?, ?)`,
        [encryptSecret('token-real', MASTER_KEY_TEST, 'tenant:1:instagram'), fixedNow, fixedNow],
      );
      const data = await admin.export('setes');
      expect(data.tenant.slug).toBe('setes');
      expect(data.tabelas.tb_tenant_config).toHaveLength(1);
      expect(data.tabelas.tb_connection).toEqual([expect.objectContaining({ credential_enc: '[omitido]' })]);
      expect(data.tabelas.tb_tenant_token).toEqual([expect.objectContaining({ token_hash: '[omitido]' })]);
      expect(data.tabelas.tb_channel_link).toEqual([expect.objectContaining({ code_hash: '[omitido]' })]);
      expect(Object.keys(data.tabelas).sort()).toEqual(EXPECTED_TABLES);
    });

    it('saída LGPD (D-M23): exige o slug, anonimiza só o tenant pedido e não apaga linha nenhuma', async () => {
      await seedTenant(pool, SEED_FILE);
      await admin.create({ nome: 'GG Escapamentos', slug: 'gg-escapamentos', config: seedConfig() });
      for (const slug of ['setes', 'gg-escapamentos']) {
        await admin.linkCode(slug);
        await admin.mcpToken(slug, 'Claude Desktop');
      }
      for (const t of [1, 2]) {
        await pool.execute(
          `INSERT INTO tb_idea (tb_tenant_id, id, origin, kind, content, transcript, media_path, pillar, summary,
                                channel_message_id, created_at, updated_at)
           VALUES (?, 1, 'telegram', 'audio', 'ideia do cliente', 'transcrição do áudio', '/data/media/x.ogg', 'ia',
                   'resumo', 'msg-1', ?, ?)`,
          [t, fixedNow, fixedNow],
        );
        await pool.execute(
          `INSERT INTO tb_usage (tb_tenant_id, job, provider, model, tokens_in, tokens_out, cost_usd, created_at, updated_at)
           VALUES (?, 'classificar_ideia', 'anthropic', 'claude-haiku-5-5', 900, 80, 0.00123, ?, ?)`,
          [t, fixedNow, fixedNow],
        );
      }
      const antes = Object.fromEntries(
        await Promise.all(EXPECTED_TABLES.map(async (t) => [t, await count(pool, t)] as const)),
      );

      await expect(admin.purge('gg-escapamentos', 'setes')).rejects.toThrow(AdminError);
      expect(await count(pool, 'tb_tenant', "deleted = 'N'")).toBe(2);

      const r = await admin.purge('gg-escapamentos', 'gg-escapamentos');
      expect(r.tenantId).toBe(2);

      // Nenhuma linha apagada (PADROES_BANCO.md §3.1).
      for (const t of EXPECTED_TABLES) expect(await count(pool, t), t).toBe(antes[t]);

      // Tudo do tenant 2 marcado como excluído e o conteúdo pessoal limpo.
      for (const def of TENANT_TABLES as readonly TenantTableDef[]) {
        expect(await count(pool, def.table, `\`${def.column}\` = 2 AND deleted = 'N'`), def.table).toBe(0);
        for (const [col, rule] of Object.entries(def.columns)) {
          if (rule === 'NULL') expect(await count(pool, def.table, `\`${def.column}\` = 2 AND \`${col}\` IS NOT NULL`), `${def.table}.${col}`).toBe(0);
        }
      }
      const [[gg]] = await pool.query<RowDataPacket[]>('SELECT name, slug, status FROM tb_tenant WHERE id = 2');
      expect(gg).toEqual({ name: '[removido]', slug: 'removido-2', status: 'suspenso' });
      const [[uso]] = await pool.query<RowDataPacket[]>('SELECT tokens_in, tokens_out, cost_usd FROM tb_usage WHERE tb_tenant_id = 2');
      expect(uso).toMatchObject({ tokens_in: 900, tokens_out: 80 });
      expect(Number(uso!.cost_usd)).toBeCloseTo(0.00123, 5);
      expect(await admin.findBySlug('gg-escapamentos')).toBeNull();
      await expect(admin.purge('gg-escapamentos', 'gg-escapamentos')).rejects.toThrow(AdminError);

      // O tenant 1 segue intacto.
      expect(await admin.findBySlug('setes')).not.toBeNull();
      expect(await count(pool, 'tb_idea', "tb_tenant_id = 1 AND deleted = 'N' AND content = 'ideia do cliente'")).toBe(1);
      expect(await count(pool, 'tb_tenant_token', "tb_tenant_id = 1 AND token_hash IS NOT NULL")).toBe(1);
      expect(await count(pool, 'tb_tenant_config', "tb_tenant_id = 1 AND active = 'S'")).toBe(1);

      // O slug fica livre para um cliente novo com o mesmo nome.
      const novo = await admin.create({ nome: 'GG Escapamentos', slug: 'gg-escapamentos', config: seedConfig() });
      expect(novo.id).toBe(3);
    });
  });
});
