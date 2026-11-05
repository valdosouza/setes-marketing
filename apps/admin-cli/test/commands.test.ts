import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Pool } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AdminError, seedTenant, TenantAdminService } from '@setes-marketing/core';
import { hasDb, resetSchema, SEED_FILE, seedConfig, testPool } from '../../../packages/marketing-core/test/helpers.js';
import { runCommand, type Io } from '../src/commands.js';

function io(answers: string[] = []): Io & { lines: string[] } {
  const lines: string[] = [];
  return {
    lines,
    out: (l) => lines.push(l),
    ask: () => Promise.resolve(answers.shift() ?? ''),
    now: () => new Date('2026-11-04T19:00:00Z'),
  };
}

describe('admin-cli sem banco', () => {
  const admin = {} as TenantAdminService;

  it('mostra a ajuda', async () => {
    const t = io();
    expect(await runCommand([], admin, t)).toBe(0);
    expect(t.lines.join('\n')).toContain('tenant:purge');
  });

  it('comando desconhecido devolve 2', async () => {
    const t = io();
    expect(await runCommand(['tenant:xpto'], admin, t)).toBe(2);
  });

  it('valida opções antes de tocar no banco', async () => {
    await expect(runCommand(['tenant:link-code'], admin, io())).rejects.toThrow('--slug é obrigatório');
    await expect(runCommand(['tenant:link-code', '--slug', 's', '--canal', 'sms'], admin, io())).rejects.toThrow(AdminError);
    await expect(runCommand(['tenant:link-code', '--slug', 's', '--horas', '999'], admin, io())).rejects.toThrow(AdminError);
    await expect(runCommand(['tenant:list', '--nao-existe'], admin, io())).rejects.toThrow();
  });
});

describe.skipIf(!hasDb)('admin-cli com banco', () => {
  let pool: Pool;
  let admin: TenantAdminService;
  const dir = mkdtempSync(join(tmpdir(), 'cli-'));

  beforeAll(() => {
    pool = testPool();
  });
  afterAll(async () => {
    await pool?.end();
  });
  beforeEach(async () => {
    await resetSchema();
    admin = new TenantAdminService(pool);
    await seedTenant(pool, SEED_FILE);
  });

  it('cria tenant a partir de arquivo e lista', async () => {
    const cfgPath = join(dir, 'gg.json');
    writeFileSync(cfgPath, JSON.stringify(seedConfig()));
    const t = io();
    await runCommand(['tenant:create', '--nome', 'GG Escapamentos', '--slug', 'gg-escapamentos', '--config', cfgPath], admin, t);
    expect(t.lines[0]).toBe('Tenant criado: #2 GG Escapamentos (gg-escapamentos)');

    const l = io();
    await runCommand(['tenant:list'], admin, l);
    expect(l.lines).toHaveLength(2);
    expect(l.lines[1]).toContain('gg-escapamentos');
  });

  it('gera código de vínculo e token mostrando-os uma vez', async () => {
    const c = io();
    await runCommand(['tenant:link-code', '--slug', 'setes'], admin, c);
    expect(c.lines[0]).toMatch(/^Código de vínculo \(uso único\): [A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(c.lines.join('\n')).toContain('/vincular');

    const k = io();
    await runCommand(['tenant:mcp-token', '--slug', 'setes', '--descricao', 'Claude Desktop'], admin, k);
    expect(k.lines[1]).toMatch(/^smk_/);
  });

  it('suspende e reativa', async () => {
    const s = io();
    await runCommand(['tenant:suspend', '--slug', 'setes'], admin, s);
    expect(s.lines[0]).toBe('Tenant setes agora está suspenso.');
    const r = io();
    await runCommand(['tenant:suspend', '--slug', 'setes', '--reativar'], admin, r);
    expect(r.lines[0]).toBe('Tenant setes agora está ativo.');
  });

  it('exporta para arquivo', async () => {
    const out = join(dir, 'export.json');
    const t = io();
    await runCommand(['tenant:export', '--slug', 'setes', '--saida', out], admin, t);
    const data = JSON.parse(readFileSync(out, 'utf8')) as { tenant: { slug: string } };
    expect(data.tenant.slug).toBe('setes');
    expect(t.lines[0]).toContain('Exportados 2 registros');
  });

  it('purge (anonimizar) pede o slug e recusa confirmação errada', async () => {
    await expect(runCommand(['tenant:purge', '--slug', 'setes'], admin, io(['outra-coisa']))).rejects.toThrow(AdminError);
    expect(await admin.findBySlug('setes')).not.toBeNull();

    const t = io(['setes']);
    await runCommand(['tenant:purge', '--slug', 'setes'], admin, t);
    expect(t.lines.join('\n')).toContain('Tenant #1 anonimizado');
    expect(await admin.findBySlug('setes')).toBeNull();
  });
});
