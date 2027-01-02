import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { hashSecret } from '../src/crypto.js';
import { migrateDown, migrateUp } from '../src/db/migrations.js';
import { inTransaction, TenantScopedRepository } from '../src/db/scoped.js';
import { loadTenantSeed, seedTenant } from '../src/db/seed.js';
import { createMarketingPool } from '../src/db/pool.js';
import { columns, tenantTables } from '../src/db/tables.js';
import { TenantAdminService } from '../src/tenant/admin.js';
import { ConfigService } from '../src/config/service.js';
import { IdeiaService } from '../src/editorial/ideias.js';
import { PostService, type CriarPost } from '../src/editorial/posts.js';
import { SemanaService } from '../src/editorial/semana.js';
import { DecisaoLogService, UsoService, type Consumo } from '../src/editorial/uso.js';
import { VinculoCanalService } from '../src/captura/canal.js';
import { CapturaService } from '../src/captura/service.js';
import { criarServidor } from '../../../apps/captura/src/http.js';
import { armazenamentoLocal } from '../../../apps/captura/src/midia.js';
import { Telegram } from '../../../apps/captura/src/telegram.js';
import updates from '../../../apps/captura/test/fixtures/updates.json';
import { verificarCarrossel } from '../../../apps/orquestrador/test/verificar-carrossel.js';
import { verificarPublicacao } from '../../../apps/orquestrador/test/verificar-publicacao.js';
import { verificarAgenda } from '../../../apps/orquestrador/test/verificar-agenda.js';
import { verificarSerie } from '../../../apps/orquestrador/test/verificar-serie.js';
import { verificarRevisar } from '../../../apps/orquestrador/test/verificar-revisar.js';
import { verificarArteNoPost } from '../../../apps/orquestrador/test/verificar-arte-no-post.js';
import { verificarFluxo } from '../../../apps/orquestrador/test/verificar-fluxo.js';
import { verificarInspector, verificarMcp } from '../../../mcps/ideias/test/verificar-mcp.js';
import { verificarInicio } from '../../../apps/orquestrador/test/verificar-inicio.js';
import { verificarMigracao0007 } from './verificar-migracao.js';

const testDb = process.env.MARKETING_TEST_DB_URL;
const dbPath = (path: string) => fileURLToPath(new URL('../../../db/' + path, import.meta.url));
let pool: Pool;

beforeAll(async () => {
  if (!testDb) return;
  const url = new URL(testDb);
  if (!/^\/marketing_test(?:_[a-z0-9]+)?$/.test(url.pathname)) {
    throw new Error('Use exclusivamente um banco descartável marketing_test');
  }
  pool = createPool({ uri: url.toString(), multipleStatements: true, timezone: 'Z' });
  const [existing] = await pool.query<RowDataPacket[]>(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  expect(existing).toHaveLength(0);
  await verificarMigracao0007(pool, dbPath('migrations'), (await loadTenantSeed(dbPath('seeds/tenant-setes.json'))).config);
  expect(await migrateUp(pool, dbPath('migrations'))).toBe(11);
  expect(await migrateUp(pool, dbPath('migrations'))).toBe(0);
  expect(await migrateDown(pool, dbPath('migrations'), true)).toBe(11);
  expect(await migrateUp(pool, dbPath('migrations'))).toBe(11);
}, 60_000);

afterAll(async () => { await pool?.end(); });

async function verificarCaptura() {
  const root = await mkdtemp(join(tmpdir(), 'captura-test-'));
  const seed = await loadTenantSeed(dbPath('seeds/tenant-setes.json'));
  const admin = new TenantAdminService(pool);
  const a = await admin.create({ ...seed.tenant, slug: 'captura-a' }, seed.config);
  const b = await admin.create({ ...seed.tenant, slug: 'captura-b' }, seed.config);
  const dbA = new TenantScopedRepository(pool, a);
  const dbB = new TenantScopedRepository(pool, b);
  const ideias = new IdeiaService(pool);
  const vinculos = new VinculoCanalService(pool);
  const captura = new CapturaService(vinculos, ideias, armazenamentoLocal(root),
    undefined, undefined, undefined, new SemanaService(pool));
  const respostas = new Map<string, string>();
  const baixados: string[] = [];
  const telegram = new Telegram('1:token-de-teste', async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/sendMessage')) {
      const body = JSON.parse(String(init?.body)) as { chat_id: string; text: string };
      respostas.set(body.chat_id, body.text);
      return Response.json({ ok: true, result: {} });
    }
    if (path.endsWith('/getFile')) {
      const body = JSON.parse(String(init?.body)) as { file_id: string };
      baixados.push(body.file_id);
      const arquivos: Record<string, string> = {
        'voz-simulada': 'voice/file.oga',
        'audio-simulado': 'music/file.mp3',
        'foto-grande': 'photos/file.jpg'
      };
      const file_path = arquivos[body.file_id];
      if (!file_path) return new Response(null, { status: 404 });
      return Response.json({ ok: true, result: { file_path, file_size: 4 } });
    }
    if (path.startsWith('/file/')) return new Response('test');
    return new Response(null, { status: 404 });
  });
  const segredo = 'segredo-sintetico';
  const server = criarServidor(captura, telegram, segredo);
  try {
    await new Promise<void>((ok, erro) => {
      server.once('error', erro);
      server.listen(0, '127.0.0.1', ok);
    });
    const endereco = server.address();
    if (!endereco || typeof endereco === 'string') throw new Error('Endereço de teste indisponível');
    const url = 'http://127.0.0.1:' + endereco.port + '/telegram/webhook';
    async function enviar(input: unknown, token = segredo, raw = false) {
      const response = await fetch(url, {
        method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': token, 'Content-Type': 'application/json' },
        body: raw ? String(input) : JSON.stringify(input)
      });
      return response.status;
    }
    async function comando(chat: number, id: number, texto: string) {
      return enviar({
        update_id: id + 1000,
        message: { message_id: id, chat: { id: chat, type: 'private' }, text: texto }
      });
    }

    const chatA = 715001;
    const chatB = 715002;
    const chatC = 715003;
    expect(await enviar(updates.texto, 'errado')).toBe(403);
    expect(await enviar('{', segredo, true)).toBe(400);
    expect(await enviar(' '.repeat(270_000), segredo, true)).toBe(413);
    expect(await enviar(updates.texto)).toBe(200);
    expect(respostas.get(String(chatA))).toContain('/vincular');
    expect(await ideias.listar(a)).toEqual([]);
    expect(baixados).toEqual([]);

    const expirado = await admin.linkCode(a);
    await dbA.execute('UPDATE tb_channel_link SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 SECOND WHERE tb_tenant_id = :tb_tenant_id AND id = :id',
      { id: expirado.id });
    await comando(chatA, 1, '/vincular ' + expirado.code);
    expect(respostas.get(String(chatA))).toMatch(/expirado/);
    const codigoA = await admin.linkCode(a);
    const codigoB = await admin.linkCode(b);
    const codigoC = await admin.linkCode(a, 'colaborador');
    expect(await comando(chatA, 2, '/vincular ' + codigoA.code)).toBe(200);
    expect((await vinculos.resolver('telegram', String(chatA)))?.context.tenantId).toBe(a.tenantId);
    await comando(chatB, 3, '/vincular ' + codigoA.code);
    expect(respostas.get(String(chatB))).toMatch(/já utilizado/);
    await comando(chatB, 4, '/vincular ' + codigoB.code);
    await comando(chatC, 5, '/vincular ' + codigoC.code);
    await comando(chatA, 6, '/vincular ' + (await admin.linkCode(b)).code);
    expect(respostas.get(String(chatA))).toMatch(/já está vinculado/);
    const [codigo] = await dbA.execute<RowDataPacket[]>(
      'SELECT code_hash FROM tb_channel_link WHERE tb_tenant_id = :tb_tenant_id AND id = :id', { id: codigoA.id }
    );
    expect(codigo[0]?.code_hash).toBeNull();

    expect(await Promise.all([enviar(updates.texto), enviar(updates.texto)])).toEqual([200, 200]);
    expect(respostas.get(String(chatA))).toBe('anotado #1');
    expect(await enviar(updates.voz)).toBe(200);
    expect(await enviar(updates.audio)).toBe(200);
    expect(await enviar(updates.foto)).toBe(200);
    expect(await enviar(updates.foto)).toBe(200);
    expect(respostas.get(String(chatA))).toBe('anotado #4');
    expect(baixados).toEqual(['voz-simulada', 'audio-simulado', 'foto-grande']);
    await comando(chatA, 20, '/urgente Ideia com prazo');
    await comando(chatC, 21, 'Ideia do colaborador');
    await comando(chatB, 11, 'Ideia privada B');
    const [rows] = await dbA.execute<RowDataPacket[]>(
      'SELECT id, type, content, media_path, status, urgent FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id ORDER BY id'
    );
    expect(rows.map(({ type }) => type)).toEqual(['texto', 'audio', 'audio', 'imagem', 'texto', 'texto']);
    expect(rows[3]).toMatchObject({ content: 'Legenda da foto', status: 'capturada' });
    expect(rows[4]).toMatchObject({ content: 'Ideia com prazo', urgent: 'S' });
    for (const row of rows.slice(1, 4)) {
      expect(row.media_path).toMatch(new RegExp('^' + a.tenantId + '/[a-f0-9]{64}\\.'));
      expect(await readFile(join(root, String(row.media_path)), 'utf8')).toBe('test');
    }
    await comando(chatC, 22, '/ideias');
    expect(respostas.get(String(chatC))).toMatch(/^#6 .*Ideia do colaborador$/);
    await comando(chatA, 23, '/ideias');
    expect(respostas.get(String(chatA))?.split('\n')).toHaveLength(5);
    expect(respostas.get(String(chatA))).not.toContain('Ideia privada B');
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-20T12:00:00Z') });
    try {
      await comando(chatB, 30, '/semana');
      expect(respostas.get(String(chatB))).toMatch(/^Semana 3 \(18\/1 a 24\/1\)[\s\S]*\n\nSemana 4 \(25\/1 a 31\/1\)[\s\S]*Confira antes[\s\S]*\/tema 4$/);
      await comando(chatB, 31, '/tema 1');
      expect(respostas.get(String(chatB))).toBe('Não há tema no calendário para a semana 1.');
      await comando(chatB, 32, '/tema 7');
      expect(respostas.get(String(chatB))).toMatch(/^anotado #2 · Escopo antes do preço\nEste assunto ainda não tem série/);
      await comando(chatB, 33, '/tema 5');
      await comando(chatB, 33, '/tema 5');
      expect(respostas.get(String(chatB))).toMatch(/^anotado #3 [\s\S]*\/gerar 3\.$/);
      expect((await ideias.obter(b, 3)).texto).toContain('Série: Legado com IA\nTema: IA lendo código Delphi antigo');
      expect(await ideias.listar(b)).toHaveLength(3);
      await comando(chatB, 34, '/descartar 2');
      await comando(chatB, 35, '/descartar 3');
    } finally {
      vi.useRealTimers();
    }
    await comando(chatC, 24, '/descartar 1');
    expect(respostas.get(String(chatC))).toBe('Ideia não encontrada.');
    await comando(chatA, 25, '/descartar 1');
    expect(respostas.get(String(chatA))).toBe('Ideia #1 descartada.');
    const [outra] = await dbB.execute<RowDataPacket[]>(
      'SELECT id, status FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id'
    );
    expect(outra).toEqual([{ id: 1, status: 'capturada' }, { id: 2, status: 'descartada' }, { id: 3, status: 'descartada' }]);
    await admin.setConfig(b, { ...seed.config, limites: { ...seed.config.limites, ideias_mes: 1 } });
    expect(await comando(chatB, 27, 'Acima do limite')).toBe(200);
    expect(respostas.get(String(chatB))).toMatch(/Limite mensal/);
    expect(await ideias.listar(b)).toHaveLength(3);
    await admin.suspend(a);
    expect(await comando(chatA, 26, 'Mensagem após suspensão')).toBe(200);
    expect(respostas.get(String(chatA))).toContain('/vincular');
    expect(await ideias.listar(a)).toHaveLength(6);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await rm(root, { recursive: true, force: true });
  }
}

it.skipIf(!testDb)('valida migrações, isolamento e saída no MySQL', async () => {
  const media = await mkdtemp(join(tmpdir(), 'marketing-test-'));
  try {
    const [schema] = await pool.query<RowDataPacket[]>(
      `SELECT table_name AS tbl, column_name AS col, is_nullable AS nullable, extra AS column_extra
       FROM information_schema.columns WHERE table_schema = DATABASE()`
    );
    const scoped = schema.filter((row) => row.col === 'tb_tenant_id').map((row) => row.tbl);
    expect(scoped.sort()).toEqual(Object.keys(tenantTables).sort());
    const [tables] = await pool.query<RowDataPacket[]>(`
      SELECT table_name AS name, engine AS engine FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name <> 'tb_schema_migration'`);
    expect(tables.map(({ name }) => name).sort()).toEqual(['tb_tenant', ...Object.keys(tenantTables)].sort());
    for (const { name, engine } of tables) {
      expect(engine).toBe('InnoDB');
      expect(schema.filter((row) => row.tbl === name).map((row) => row.col)).toEqual(
        expect.arrayContaining(['created_at', 'updated_at', 'deleted'])
      );
    }
    const [foreignKeys] = await pool.query<RowDataPacket[]>(`
      SELECT table_name AS tbl, column_name AS col, referenced_table_name AS target,
             referenced_column_name AS target_col, referenced_table_schema = DATABASE() AS same_schema
      FROM information_schema.key_column_usage
      WHERE table_schema = DATABASE() AND referenced_table_name = 'tb_tenant' AND column_name = 'tb_tenant_id'`);
    expect(foreignKeys.map(({ tbl }) => tbl).sort()).toEqual(scoped);
    for (const key of foreignKeys) {
      expect(key).toMatchObject({ col: 'tb_tenant_id', target: 'tb_tenant', target_col: 'id', same_schema: 1 });
    }
    expect(schema.filter((row) => row.column_extra === 'auto_increment').map((row) => row.tbl).sort())
      .toEqual(['tb_decision_log', 'tb_usage']);
    for (const [table, [keep, personal, secret]] of Object.entries(tenantTables)) {
      const actual = schema.filter((row) => row.tbl === table);
      expect(actual.map((row) => row.col).sort())
        .toEqual([...columns(keep), ...columns(personal), ...columns(secret)].sort());
      for (const column of [...columns(personal), ...columns(secret)]) {
        expect(actual.find((row) => row.col === column)?.nullable).toBe('YES');
      }
    }

    const seed = await loadTenantSeed(dbPath('seeds/tenant-setes.json'));
    const admin = new TenantAdminService(pool);
    await seedTenant(pool, seed);
    await seedTenant(pool, seed);
    const setes = await admin.bySlug('setes');
    const other = await admin.create({ ...seed.tenant, nome: 'Outro', slug: 'outro' }, seed.config);
    expect(setes.tenantId).toBe(1);
    expect(other.tenantId).toBe(2);
    await expect(admin.setConfig(setes, {})).rejects.toThrow();
    const revised = { ...seed.config, marca: { ...seed.config.marca, nome: 'Setes atualizada' } };
    expect(await admin.setConfig(setes, revised)).toBe(2);
    await seedTenant(pool, seed);
    expect((await admin.config(setes)).config.marca.nome).toBe('Setes atualizada');
    expect((await admin.config(other)).version).toBe(1);

    const guard = new TenantScopedRepository(pool, setes);
    expect(() => guard.execute('SELECT 1')).toThrow();
    expect(() => guard.execute('SELECT :tb_tenant_id', { tb_tenant_id: other.tenantId })).toThrow();
    await expect(guard.lockTenant(true)).rejects.toThrow(/transação ativa/);
    await expect(guard.nextId('tb_tenant_token')).rejects.toThrow(/transação ativa/);
    const locked = await inTransaction(pool, async (connection) => {
      const db = new TenantScopedRepository(connection, setes);
      await expect(db.nextId('tb_tenant_token')).rejects.toThrow(/Trave a linha do cliente/);
      await db.lockTenant(true);
      const otherDb = new TenantScopedRepository(connection, other);
      await expect(otherDb.nextId('tb_tenant_token')).rejects.toThrow(/Trave a linha do cliente/);
      return db;
    });
    await expect(locked.nextId('tb_tenant_token')).rejects.toThrow(/transação ativa/);
    const [first, ...issued] = await Promise.all([
      admin.mcpToken(setes), admin.mcpToken(other), admin.mcpToken(other), admin.mcpToken(other)
    ]);
    expect(first.id).toBe(1);
    expect(issued.map(({ id }) => id).sort()).toEqual([1, 2, 3]);
    const link = await admin.linkCode(setes);
    const [links] = await pool.query<RowDataPacket[]>(
      'SELECT code_hash, TIMESTAMPDIFF(HOUR, created_at, expires_at) AS hours FROM tb_channel_link'
    );
    expect(links[0]).toMatchObject({ code_hash: hashSecret(link.code), hours: 24 });
    expect((await admin.resolveToken(first.token))?.tenantId).toBe(1);
    expect(await admin.revokeToken(setes, 2)).toBe(false);
    expect(await admin.revokeToken(other, 1)).toBe(true);
    expect(await admin.revokeToken(other, 1)).toBe(false);
    const exported = await admin.export(setes);
    expect(exported.tb_tenant_token).toHaveLength(1);
    expect(exported.tb_tenant_token?.[0]).not.toHaveProperty('token_hash');
    expect(exported.tb_channel_link?.[0]).not.toHaveProperty('code_hash');
    expect(exported.tb_tenant?.[0]?.id).toBe(1);

    await mkdir(join(media, '1'));
    await mkdir(join(media, '2'));
    await writeFile(join(media, '1', 'fixture.txt'), 'fixture');
    await writeFile(join(media, '2', 'fixture.txt'), 'fixture');
    await guard.execute(
      `INSERT INTO tb_usage (tb_tenant_id, job, provider, model, cost_usd, created_at, updated_at)
       VALUES (:tb_tenant_id, 'classificar', 'anthropic', 'modelo', 0.00042, UTC_TIMESTAMP(), UTC_TIMESTAMP())`
    );
    await expect(admin.purge(setes, 'outro', media)).rejects.toThrow(/Confirmação/);
    await admin.suspend(setes);
    expect(await admin.resolveToken(first.token)).toBeUndefined();
    await expect(admin.mcpToken(setes)).rejects.toThrow(/suspenso/);
    await admin.purge(setes, 'setes', media);
    await expect(admin.bySlug('setes')).rejects.toThrow();
    const [tokens] = await guard.execute<RowDataPacket[]>(
      'SELECT token_hash, deleted FROM tb_tenant_token WHERE tb_tenant_id = :tb_tenant_id'
    );
    expect(tokens[0]).toMatchObject({ token_hash: null, deleted: 'S' });
    const [usage] = await guard.execute<RowDataPacket[]>(
      'SELECT cost_usd, deleted FROM tb_usage WHERE tb_tenant_id = :tb_tenant_id'
    );
    expect(usage[0]).toMatchObject({ cost_usd: '0.00042', deleted: 'S' });
    expect((await admin.config(other)).config.marca.nome).toBe(seed.config.marca.nome);
    expect(await readdir(media)).toEqual(['2']);
  } finally {
    await rm(media, { recursive: true, force: true });
  }
}, 30_000);

it.skipIf(!testDb)('executa Fase 2 com ideias, rascunhos e consumo isolados por cliente', async () => {
  const seed = await loadTenantSeed(dbPath('seeds/tenant-setes.json'));
  const admin = new TenantAdminService(pool);
  const config = new ConfigService(pool);
  const ideias = new IdeiaService(pool);
  const posts = new PostService(pool);
  const semanas = new SemanaService(pool);
  const uso = new UsoService(pool);
  const log = new DecisaoLogService(pool);
  const a = await admin.create({ ...seed.tenant, slug: 'cliente-editorial-a' }, seed.config);
  const b = await admin.create({ ...seed.tenant, slug: 'cliente-editorial-b' }, seed.config);
  const dbA = new TenantScopedRepository(pool, a);
  const dbB = new TenantScopedRepository(pool, b);
  const reduzida = {
    ...seed.config,
    semana_padrao: seed.config.semana_padrao.filter(({ dia }) => ['segunda', 'sexta'].includes(dia)),
    limites: { ideias_mes: 5, posts_semana: 2 }
  };

  (await config.ativa(a)).config.marca.nome = 'mutação local';
  expect((await config.ativa(a)).config.marca.nome).toBe(seed.config.marca.nome);
  expect(await admin.setConfig(a, reduzida)).toBe(2);
  expect((await config.ativa(a)).config.semana_padrao).toHaveLength(2);
  expect((await config.ativa(b)).config.semana_padrao).toHaveLength(5);

  const [ideiaA, ideiaB] = await Promise.all([
    ideias.criar(a, { texto: 'Ideia A' }),
    ideias.criar(b, { texto: 'Ideia B', urgente: true })
  ]);
  expect(ideiaA.id).toBe(ideiaB.id);
  expect((await ideias.obter(a, ideiaB.id)).texto).toBe('Ideia A');
  expect((await Promise.all(Array.from({ length: 4 }, (_, i) =>
    ideias.criar(b, { texto: 'Ideia concorrente ' + i })
  ))).map(({ id }) => id).sort()).toEqual([2, 3, 4, 5]);
  await expect(ideias.editar(a, ideiaA.id, { pilar: 'inventado' })).rejects.toThrow(/Pilar/);
  await expect(ideias.editar(a, ideiaA.id, { publico: 'inventado' })).rejects.toThrow(/Público/);
  await expect(ideias.editar(a, ideiaA.id, { serie: 'inventada' })).rejects.toThrow(/Série/);
  const medicao: Consumo = {
    job: 'classificar_ideia', modelo: 'modelo-de-teste', provedor: 'anthropic', tokens_entrada: 40, custo_usd: 0.00042
  };
  const classe = { pilar: 'fiscal', publico: 'lojista', serie: 'reforma_60', resumo: 'Resumo A', urgente: false };
  await expect(ideias.classificar(a, ideiaA.id, classe, { ...medicao, custo_usd: -1 })).rejects.toThrow();
  expect((await ideias.obter(a, ideiaA.id)).status).toBe('capturada');
  await expect(ideias.classificar(a, ideiaA.id, classe, medicao)).resolves.toMatchObject({ status: 'classificada' });
  expect((await ideias.obter(b, ideiaB.id)).status).toBe('capturada');
  const soB = await ideias.criar(b, { texto: 'Bê exclusivo' });
  await expect(ideias.editar(a, soB.id, { urgente: true })).rejects.toThrow('Ideia não encontrada');

  const urgenteA = await ideias.criar(a, { texto: 'Urgente A' });
  await ideias.editar(a, urgenteA.id, { pilar: 'ia', urgente: true });
  const focoA = await ideias.criar(a, { texto: 'Foco A' });
  await ideias.editar(a, focoA.id, { pilar: 'produto' });
  const livreA = await ideias.criar(a, { texto: 'Outra A' });
  await ideias.editar(a, livreA.id, { pilar: 'ia' });
  expect((await ideias.listar(a, { pilar: 'fiscal', publico: 'lojista', desde: new Date('2020-01-01') }))
    .map(({ texto }) => texto)).toEqual(['Ideia A']);
  expect((await semanas.obter(a, '2026-W44')).candidatas.map(({ id }) => id))
    .toEqual([urgenteA.id, focoA.id, ideiaA.id, livreA.id]);
  expect((await semanas.obter(b, '2026-W44')).candidatas).toEqual([]);

  expect(() => ideias.mesclar(a, [focoA.id, focoA.id], 'Duplicada')).toThrow(/repetidos/);
  const mesclada = await ideias.mesclar(a, [focoA.id, livreA.id], 'Consolidada');
  expect(await ideias.obter(a, focoA.id)).toMatchObject({ status: 'usada', mescladaEm: mesclada.id });
  await expect(ideias.editar(a, focoA.id, { urgente: true })).rejects.toThrow(/usada/);
  await expect(uso.conferirIdeias(a)).rejects.toThrow(/Limite mensal/);
  await expect(ideias.criar(a, { texto: 'Acima do limite' })).rejects.toThrow(/Limite mensal/);
  await uso.conferirIdeias(b);

  const rascunho: CriarPost = {
    semana: '2026-W44', dia: 'segunda', formato: 'reel', serie: 'reforma_60', tema: 'Fiscal',
    roteiro: { gancho: 'Nota', texto_tela: ['Exemplo'], falas: ['Fala'] }, legenda: 'Legenda',
    ideia_ids: [ideiaA.id], palavra_chave: 'NOTA'
  };
  await expect(semanas.marcarPronta(a, rascunho.semana)).rejects.toThrow(/semana-padrão/);
  await expect(posts.criarRascunho(a, { ...rascunho, ideia_ids: [mesclada.id] })).rejects.toThrow(/Transição inválida/);
  await expect(posts.criarRascunho(a, { ...rascunho, palavra_chave: 'INVENTADA' })).rejects.toThrow(/Palavra/);
  await expect(posts.criarRascunho(a, { ...rascunho, dia: 'quarta' })).rejects.toThrow(/Dia e formato/);
  await expect(ideias.editar(a, ideiaA.id, { pilar: 'ia' })).rejects.toThrow(/série precisa pertencer/);
  const postA = await posts.criarRascunho(a, rascunho);
  const postB = await posts.criarRascunho(b, { ...rascunho, ideia_ids: [], tema: 'Tema B' });
  expect(postA.id).toBe(postB.id);
  expect(await posts.obter(a, postA.id)).toMatchObject({ ideias: [{ texto: 'Ideia A', status: 'em_pauta' }] });
  expect(await posts.obter(b, postB.id)).toMatchObject({ ideias: [], tema: 'Tema B' });
  expect(await posts.editar(a, postA.id, { palavra_chave: null })).toMatchObject({ palavra_chave: null, versao: 1 });
  await expect(posts.obter(b, postB.id + 1)).rejects.toThrow('Post não encontrado');
  await uso.conferirPosts(a, rascunho.semana);
  const carrossel = {
    ...rascunho, dia: 'sexta', formato: 'carrossel' as const, ideia_ids: [],
    roteiro: { slides: Array.from({ length: 5 }, (_, n) => ({ titulo: 'Slide ' + n, corpo: 'Exemplo' })) }
  };
  expect(() => posts.criarRascunho(a, { ...carrossel, roteiro: { slides: [] } })).toThrow();
  const disputa = await Promise.allSettled([
    posts.criarRascunho(a, carrossel),
    posts.criarRascunho(a, { ...rascunho, dia: 'sexta', ideia_ids: [] })
  ]);
  const aceitos = disputa.flatMap((resultado) => resultado.status === 'fulfilled' ? [resultado.value] : []);
  expect(aceitos).toHaveLength(1);
  expect(disputa.some((resultado) => resultado.status === 'rejected' &&
    String(resultado.reason).includes('Limite semanal'))).toBe(true);
  const [segundo] = aceitos;
  if (!segundo) throw new Error('Nenhum post ocupou a última posição');
  await expect(uso.conferirPosts(a, rascunho.semana)).rejects.toThrow(/Limite semanal/);
  await expect(semanas.marcarPronta(a, rascunho.semana)).resolves.toEqual({ ok: true });
  await expect(semanas.marcarPronta(a, rascunho.semana)).resolves.toEqual({ ok: true });
  await expect(semanas.marcarPronta(b, rascunho.semana)).rejects.toThrow();
  expect((await semanas.obter(a, rascunho.semana)).status).toBe('pronta');
  await dbA.execute("UPDATE tb_post SET status = 'aprovado' WHERE tb_tenant_id = :tb_tenant_id AND id = :id",
    { id: segundo.id });
  expect(await posts.editar(a, segundo.id, { legenda: 'Nova legenda' })).toMatchObject({ versao: 2, status: 'rascunho' });
  expect((await semanas.obter(a, rascunho.semana)).status).toBe('aberta');
  await semanas.marcarPronta(a, rascunho.semana);
  await posts.descartar(a, postA.id);
  await expect(posts.descartar(a, postA.id)).resolves.toMatchObject({ status: 'descartado' });
  expect((await ideias.obter(a, ideiaA.id)).status).toBe('classificada');
  expect((await semanas.obter(a, rascunho.semana)).status).toBe('aberta');
  expect((await posts.obter(b, postB.id)).status).toBe('rascunho');
  await uso.registrar(b, { ...medicao, tokens_entrada: 100 });
  await log.registrar(b, { job: 'montar_semana', entidade: 'semana', dados: { ciclo: 'A' } });
  const [usoA] = await dbA.execute<RowDataPacket[]>('SELECT tokens_in FROM tb_usage WHERE tb_tenant_id = :tb_tenant_id');
  const [usoB] = await dbB.execute<RowDataPacket[]>('SELECT tokens_in FROM tb_usage WHERE tb_tenant_id = :tb_tenant_id');
  expect(usoA).toEqual([{ tokens_in: 40 }]);
  expect(usoB).toEqual([{ tokens_in: 100 }]);
  const [logA] = await dbA.execute<RowDataPacket[]>('SELECT entity_id FROM tb_decision_log WHERE tb_tenant_id = :tb_tenant_id');
  const [logB] = await dbB.execute<RowDataPacket[]>('SELECT entity_id FROM tb_decision_log WHERE tb_tenant_id = :tb_tenant_id');
  expect(logA).toEqual([{ entity_id: ideiaA.id }]);
  expect(logB).toEqual([{ entity_id: null }]);
}, 30_000);

it.skipIf(!testDb)('captura mensagens pelo webhook com vínculo, mídia, comandos e isolamento', verificarCaptura, 30_000);

it.skipIf(!testDb || !process.env.MARKETING_TEST_REDIS_URL)(
  'processa áudio, classificação, avisos e resumo com BullMQ e MySQL', async () => {
    const seed = await loadTenantSeed(dbPath('seeds/tenant-setes.json'));
    await verificarFluxo(pool, seed, process.env.MARKETING_TEST_REDIS_URL ?? '');
  }, 30_000
);

it.skipIf(!testDb || !process.env.MARKETING_TEST_REDIS_URL)(
  'entrega álbum sem repetir e registra ajuste, descarte e aprovação na versão certa', async () => {
    const seed = await loadTenantSeed(dbPath('seeds/tenant-setes.json'));
    await verificarCarrossel(pool, seed, process.env.MARKETING_TEST_REDIS_URL ?? '');
  }, 30_000
);

it.skipIf(!testDb)('liga o post à arte aprovada e recusa dados inválidos no banco', async () => {
  await verificarArteNoPost(pool, await loadTenantSeed(dbPath('seeds/tenant-setes.json')));
}, 30_000);

it.skipIf(!testDb || !process.env.MARKETING_TEST_REDIS_URL)(
  'publica a arte aprovada uma vez só e guarda a autorização cifrada', async () => {
    await verificarPublicacao(pool, await loadTenantSeed(dbPath('seeds/tenant-setes.json')), process.env.MARKETING_TEST_REDIS_URL ?? '');
  }, 60_000
);

it.skipIf(!testDb || !process.env.MARKETING_TEST_REDIS_URL)(
  'monta a semana, pede a aprovação e publica só o aprovado, na hora', async () => {
    await verificarAgenda(pool, await loadTenantSeed(dbPath('seeds/tenant-setes.json')), process.env.MARKETING_TEST_REDIS_URL ?? '');
  }, 60_000
);

it.skipIf(!testDb || !process.env.MARKETING_TEST_REDIS_URL)(
  'publica a série em partes sempre na ordem', async () => {
    await verificarSerie(pool, await loadTenantSeed(dbPath('seeds/tenant-setes.json')), process.env.MARKETING_TEST_REDIS_URL ?? '');
  }, 60_000
);

it.skipIf(!testDb || !process.env.MARKETING_TEST_REDIS_URL)(
  'reenvia a arte e refaz até a aprovada com /revisar', async () => {
    await verificarRevisar(pool, await loadTenantSeed(dbPath('seeds/tenant-setes.json')), process.env.MARKETING_TEST_REDIS_URL ?? '');
  }, 60_000
);

it.skipIf(!testDb)('fixa fuso, isolamento e modo estrito em cada conexão', async () => {
  const url = new URL(testDb ?? '');
  const sessao = createMarketingPool({
    DB_HOST: url.hostname, DB_PORT: Number(url.port || 3306), DB_DATABASE: url.pathname.slice(1),
    DB_USER: decodeURIComponent(url.username), DB_PASSWORD: decodeURIComponent(url.password)
  } as Parameters<typeof createMarketingPool>[0]);
  try {
    const [rows] = await sessao.query<RowDataPacket[]>(
      'SELECT @@SESSION.time_zone AS fuso, @@SESSION.transaction_isolation AS isolamento, @@SESSION.sql_mode AS modo'
    );
    expect(rows[0]).toMatchObject({ fuso: '+00:00', isolamento: 'REPEATABLE-READ', modo: expect.stringContaining('STRICT_TRANS_TABLES') });
  } finally {
    await sessao.end();
  }
});

it.skipIf(!testDb || !process.env.MARKETING_TEST_REDIS_URL)(
  'espera o MySQL ao iniciar os três processos e segue quando ele volta',
  async () => { await verificarInicio(testDb ?? '', process.env.MARKETING_TEST_REDIS_URL ?? ''); }, 40_000
);

it.skipIf(!testDb)('exercita MCP com ferramentas, recurso e isolamento por token', async () => {
  const seed = await loadTenantSeed(dbPath('seeds/tenant-setes.json'));
  await verificarMcp(pool, seed, testDb ?? '');
}, 30_000);

it.skipIf(!testDb || !process.env.MARKETING_TEST_MCP_INSPECTOR)(
  'exercita as onze ferramentas no MCP Inspector CLI pelos dois transportes', async () => {
    const seed = await loadTenantSeed(dbPath('seeds/tenant-setes.json'));
    await verificarInspector(pool, seed, testDb ?? '', process.env.MARKETING_TEST_MCP_INSPECTOR ?? '');
  }, 180_000
);
