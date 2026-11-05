import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CryptoEnvSchema,
  CryptoError,
  DbEnvSchema,
  decryptSecret,
  encryptSecret,
  EnvError,
  generateAccessToken,
  generateLinkCode,
  loadEnv,
  loadMigrations,
  MigrationError,
  normalizeLinkCode,
  parseTenantConfig,
  sha256Hex,
  TenantConfigError,
  TenantContext,
  TenantContextError,
  TenantScopedRepository,
  type Queryable,
} from '../src/index.js';
import { MASTER_KEY_TEST, seedConfig } from './helpers.js';

// ---------------------------------------------------------------- env
describe('env', () => {
  it('aplica padrões e converte a porta', () => {
    const env = loadEnv(DbEnvSchema, { DB_HOST: 'h', DB_USER: 'u', DB_PORT: '3307' });
    expect(env).toEqual({ DB_HOST: 'h', DB_PORT: 3307, DB_USER: 'u', DB_PASSWORD: '', DB_DATABASE: 'marketing' });
  });

  it('falha citando o nome da variável, nunca o valor', () => {
    const segredo = 'valor-super-secreto-que-nao-pode-vazar';
    let err: unknown;
    try {
      loadEnv(CryptoEnvSchema, { MASTER_KEY: segredo });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(EnvError);
    expect((err as Error).message).toContain('MASTER_KEY');
    expect((err as Error).message).not.toContain(segredo);
  });

  it('exige MASTER_KEY de 32 bytes', () => {
    expect(() => loadEnv(CryptoEnvSchema, { MASTER_KEY: Buffer.alloc(16).toString('base64') })).toThrow(EnvError);
    expect(loadEnv(CryptoEnvSchema, { MASTER_KEY: MASTER_KEY_TEST }).MASTER_KEY).toBe(MASTER_KEY_TEST);
  });

  it('recusa nome de banco com caracteres perigosos', () => {
    expect(() => loadEnv(DbEnvSchema, { DB_HOST: 'h', DB_USER: 'u', DB_DATABASE: 'x`; DROP' })).toThrow(EnvError);
  });
});

// ---------------------------------------------------------------- crypto
describe('crypto', () => {
  it('cifra e decifra', () => {
    const blob = encryptSecret('token-instagram', MASTER_KEY_TEST, 'tenant:1:instagram');
    expect(blob.includes(Buffer.from('token-instagram'))).toBe(false);
    expect(decryptSecret(blob, MASTER_KEY_TEST, 'tenant:1:instagram')).toBe('token-instagram');
  });

  it('cada cifragem usa IV novo', () => {
    expect(encryptSecret('x', MASTER_KEY_TEST).equals(encryptSecret('x', MASTER_KEY_TEST))).toBe(false);
  });

  it('recusa dado adulterado, chave errada e segredo de outro tenant', () => {
    const blob = encryptSecret('segredo', MASTER_KEY_TEST, 'tenant:1:instagram');
    const adulterado = Buffer.from(blob);
    adulterado[adulterado.length - 1]! ^= 0xff;
    expect(() => decryptSecret(adulterado, MASTER_KEY_TEST, 'tenant:1:instagram')).toThrow(CryptoError);
    expect(() => decryptSecret(blob, Buffer.alloc(32, 9).toString('base64'), 'tenant:1:instagram')).toThrow(CryptoError);
    expect(() => decryptSecret(blob, MASTER_KEY_TEST, 'tenant:2:instagram')).toThrow(CryptoError);
    expect(() => decryptSecret(Buffer.from([9, 9]), MASTER_KEY_TEST)).toThrow(CryptoError);
  });

  it('recusa chave mestra de tamanho errado', () => {
    expect(() => encryptSecret('x', Buffer.alloc(8).toString('base64'))).toThrow(CryptoError);
  });

  it('gera código de vínculo legível e o normaliza', () => {
    const code = generateLinkCode();
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    expect(normalizeLinkCode(` ${code.toLowerCase().replace('-', '')} `)).toBe(code);
    expect(normalizeLinkCode('ab-c')).toBe('ABC');
  });

  it('gera tokens únicos com prefixo e hash estável', () => {
    const a = generateAccessToken();
    expect(a).toMatch(/^smk_[\w-]{43}$/);
    expect(a).not.toBe(generateAccessToken());
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

// ---------------------------------------------------------------- TenantContext
describe('TenantContext', () => {
  it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('recusa id inválido %s', (id) => {
    expect(() => TenantContext.of(id)).toThrow(TenantContextError);
  });

  it('é imutável', () => {
    const ctx = TenantContext.of(1);
    expect(Object.isFrozen(ctx)).toBe(true);
    expect(ctx.toLogFields()).toEqual({ tenant_id: 1 });
  });
});

// ---------------------------------------------------------------- TenantConfig
describe('TenantConfig', () => {
  const base = () => structuredClone(seedConfig()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

  it('aceita a configuração da Setes', () => {
    const cfg = parseTenantConfig(base());
    expect(cfg.pilares.reduce((s, p) => s + p.peso_percentual, 0)).toBe(100);
    expect(cfg.rodizio.ancora_semana_iso).toBe('2026-W44');
    expect(cfg.rodizio.ciclos.map((c) => c.rotulo)).toEqual(['A', 'B', 'C', 'D']);
    expect(cfg.series).toHaveLength(9);
    expect(cfg.palavras_chave.map((p) => p.palavra)).toEqual(['NOTA', 'DEMO', 'LEGADO', 'PROMPT', 'PROJETO', 'WEB']);
  });

  const invalidos: [string, (c: Record<string, any>) => void, string][] = [ // eslint-disable-line @typescript-eslint/no-explicit-any
    ['pesos que não somam 100', (c) => (c.pilares[0].peso_percentual = 31), 'somam 101%'],
    ['série com pilar inexistente', (c) => (c.series[0].pilar_id = 'marketing'), 'pilar inexistente: marketing'],
    ['ciclo com pilar inexistente', (c) => c.rodizio.ciclos[0].pilares_foco.push('xpto'), 'pilar inexistente: xpto'],
    ['pilar com público inexistente', (c) => c.pilares[0].publicos.push('investidor'), 'público inexistente'],
    ['id de série repetido', (c) => c.series.push({ ...c.series[0] }), 'id repetido: pilula_ia'],
    ['palavra-chave minúscula', (c) => (c.palavras_chave[0].palavra = 'nota'), 'MAIÚSCULAS'],
    ['hora inválida', (c) => (c.horarios.montar_semana.hora = '25:00'), 'HH:MM'],
    ['semana ISO inválida', (c) => (c.rodizio.ancora_semana_iso = '2026-44'), 'semana ISO'],
    ['formato desconhecido', (c) => (c.series[0].formato = 'live'), 'series'],
    ['sem perfil de voz', (c) => (c.voz.perfil_markdown = 'curto'), 'perfil de voz'],
    ['versão de schema errada', (c) => (c.schema_version = 2), 'schema_version'],
  ];

  it.each(invalidos)('recusa %s', (_nome, mutate, trecho) => {
    const c = base();
    mutate(c);
    let err: unknown;
    try {
      parseTenantConfig(c);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(TenantConfigError);
    expect((err as Error).message).toContain(trecho);
  });
});

// ---------------------------------------------------------------- TenantScopedRepository
class FakeDb {
  calls: { sql: string; params: unknown }[] = [];
  execute(opts: { sql: string }, params: unknown) {
    this.calls.push({ sql: opts.sql, params });
    return Promise.resolve([[{ ok: 1 }], []]);
  }
}

class RepoDeTeste extends TenantScopedRepository {
  constructor(db: Queryable, ctx: TenantContext) {
    super(db, ctx);
  }
  listar(sql: string, params = {}) {
    return this.select(sql, params);
  }
  async proximo() {
    await this.lockTenant();
    return this.nextId('tb_idea');
  }
}

describe('TenantScopedRepository', () => {
  const db = () => new FakeDb() as unknown as Queryable & FakeDb;

  it('injeta o tenant do contexto', async () => {
    const fake = db();
    await new RepoDeTeste(fake, TenantContext.of(7)).listar('SELECT * FROM t WHERE tb_tenant_id = :tb_tenant_id AND x = :x', { x: 1 });
    expect(fake.calls[0]!.params).toEqual({ x: 1, tb_tenant_id: 7 });
  });

  it('recusa SQL sem filtro de tenant', async () => {
    await expect(new RepoDeTeste(db(), TenantContext.of(7)).listar('SELECT * FROM t')).rejects.toThrow(TenantContextError);
  });

  it('recusa tb_tenant_id vindo de parâmetro', async () => {
    await expect(
      new RepoDeTeste(db(), TenantContext.of(7)).listar('SELECT * FROM t WHERE tb_tenant_id = :tb_tenant_id', { tb_tenant_id: 99 }),
    ).rejects.toThrow(TenantContextError);
  });

  it('recusa o marcador antigo :tenant_id', async () => {
    await expect(
      new RepoDeTeste(db(), TenantContext.of(7)).listar('SELECT * FROM t WHERE tenant_id = :tenant_id'),
    ).rejects.toThrow(TenantContextError);
  });

  it('recusa cunhar número fora de transação (Pool em autocommit — D-M21)', async () => {
    const pool = Object.assign(db(), { getConnection: () => Promise.reject(new Error('não usado')) });
    await expect(new RepoDeTeste(pool, TenantContext.of(7)).proximo()).rejects.toThrow(/transação/);
    expect(pool.calls).toHaveLength(0);
  });

  it('cunha número travando o cliente antes, na conexão da transação', async () => {
    const conn = db();
    expect(await new RepoDeTeste(conn, TenantContext.of(7)).proximo()).toBe(1);
    expect(conn.calls.map((c) => c.sql)).toEqual([
      'SELECT id FROM tb_tenant WHERE id = :tb_tenant_id FOR UPDATE',
      'SELECT COALESCE(MAX(id), 0) + 1 AS n FROM `tb_idea` WHERE tb_tenant_id = :tb_tenant_id FOR UPDATE',
    ]);
    expect(conn.calls.every((c) => (c.params as { tb_tenant_id: number }).tb_tenant_id === 7)).toBe(true);
  });

  it('não existe sem TenantContext', () => {
    expect(() => new RepoDeTeste(db(), { tenantId: 1 } as TenantContext)).toThrow(TenantContextError);
  });
});

// ---------------------------------------------------------------- migrações (arquivos)
describe('loadMigrations', () => {
  it('ordena por versão e calcula checksum', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-'));
    writeFileSync(join(dir, '0002_b.up.sql'), 'SELECT 2;');
    writeFileSync(join(dir, '0002_b.down.sql'), 'SELECT -2;');
    writeFileSync(join(dir, '0001_a.up.sql'), 'SELECT 1;');
    writeFileSync(join(dir, '0001_a.down.sql'), 'SELECT -1;');
    writeFileSync(join(dir, 'LEIAME.md'), 'ignorado');
    const list = loadMigrations(dir);
    expect(list.map((m) => m.version)).toEqual([1, 2]);
    expect(list[0]!.checksum).toBe(sha256Hex('SELECT 1;'));
  });

  it('exige up e down', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-'));
    writeFileSync(join(dir, '0001_a.up.sql'), 'SELECT 1;');
    expect(() => loadMigrations(dir)).toThrow(MigrationError);
  });

  it('recusa versão com dois nomes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-'));
    for (const n of ['a', 'b']) {
      writeFileSync(join(dir, `0001_${n}.up.sql`), 'x');
      writeFileSync(join(dir, `0001_${n}.down.sql`), 'x');
    }
    expect(() => loadMigrations(dir)).toThrow(MigrationError);
  });
});
