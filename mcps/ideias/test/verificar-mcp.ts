import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { expect } from 'vitest';
import { TenantAdminService, TenantScopedRepository, type MarketingPool, type TenantSeed } from '@setes/marketing-core';
import { criarHttpMcp } from '../src/http.js';
import { planoUri } from '../src/plano.js';

const ferramentas = [
  'calendar_get_week', 'ideas_add', 'ideas_list', 'ideas_merge', 'ideas_update', 'plan_get',
  'posts_create_draft', 'posts_discard', 'posts_get', 'posts_update', 'week_mark_ready'
];

const rascunho = {
  semana: '2026-W44', formato: 'reel', dia: 'segunda', serie: 'reforma_60', tema: 'Emissão fiscal',
  roteiro: { gancho: 'Qual é a diferença?', texto_tela: ['Um exemplo'], falas: ['Vamos entender.'] },
  legenda: 'Legenda original', palavra_chave: 'NOTA'
};

async function conectar(transport: Transport) {
  const client = new Client({ name: 'teste-setes-mcp', version: '1.0.0' });
  try {
    await client.connect(transport);
    return client;
  } catch (error) {
    await client.close();
    throw error;
  }
}

async function chamar(client: Client, name: string, args?: Record<string, unknown>) {
  const result = await client.callTool({ name, ...(args === undefined ? {} : { arguments: args }) });
  return {
    erro: result.isError === true,
    resultado: result.structuredContent as Record<string, unknown> | undefined,
    conteudo: JSON.stringify(result.content)
  };
}

async function executarFluxo(client: Client, marca: string) {
  const lista = await client.listTools();
  expect(lista.tools.map(({ name }) => name).sort()).toEqual(ferramentas);
  expect(lista.tools.some(({ inputSchema }) => inputSchema.properties && 'tenant_id' in inputSchema.properties)).toBe(false);
  await expect(chamar(client, 'ideas_add', { texto: 'ignorar', tenant_id: 777 })).resolves.toMatchObject({ erro: true });
  await expect(chamar(client, 'calendar_get_week', { semana: '2026-W54' })).resolves
    .toMatchObject({ erro: true, conteudo: expect.stringContaining('Semana ISO inválida') });

  const plano = await chamar(client, 'plan_get');
  expect(plano.resultado?.markdown).toContain('Plano editorial · ' + marca);
  expect((await client.listResources()).resources.map(({ uri }) => uri)).toEqual([planoUri]);
  const resource = await client.readResource({ uri: planoUri });
  expect(resource.contents[0]).toMatchObject({ mimeType: 'text/markdown', text: plano.resultado?.markdown });

  const primeira = await chamar(client, 'ideas_add', { texto: 'Primeira ideia ' + marca, urgente: true });
  const segunda = await chamar(client, 'ideas_add', { texto: 'Segunda ideia ' + marca });
  expect(primeira.resultado).toEqual({ id: 1 });
  expect(segunda.resultado).toEqual({ id: 2 });
  expect((await chamar(client, 'ideas_list', { limite: 1, desde: '2026-01-01' })).resultado)
    .toMatchObject({ ideias: [{ id: 1, urgente: true, status: 'capturada' }] });
  await expect(chamar(client, 'ideas_list', { pilar: 'fora-do-plano' })).resolves
    .toMatchObject({ erro: true, conteudo: expect.stringContaining('Pilar fora do plano editorial') });

  const consolidada = await chamar(client, 'ideas_merge', { ids: [1, 2], texto_consolidado: 'Consolidação ' + marca });
  expect(consolidada.resultado).toEqual({ id: 3 });
  expect((await chamar(client, 'ideas_update', { id: 3, pilar: 'fiscal', publico: 'lojista', serie: 'reforma_60' })).resultado)
    .toMatchObject({ id: 3, status: 'classificada' });
  expect((await chamar(client, 'calendar_get_week', { semana: '2026-W44' })).resultado).toMatchObject({
    ciclo: 'A', status: 'aberta', candidatas: [{ id: 3, trecho: 'Consolidação ' + marca }]
  });
  expect((await chamar(client, 'calendar_get_week', { semana: '2027-W04' })).resultado).toMatchObject({
    ciclo: 'A', tema: 'A reforma mudou de data', pauta: { pilar: 'fiscal', conferir: expect.stringContaining('1º de março') }
  });
  expect((await chamar(client, 'week_mark_ready', { semana: '2026-W44' })).erro).toBe(true);

  const criado = await chamar(client, 'posts_create_draft', { ...rascunho, ideia_ids: [3], tema: 'Fiscal ' + marca, modelo: 'modelo-teste' });
  expect(criado.resultado).toEqual({ post_id: 1 });
  await expect(chamar(client, 'ideas_update', { id: 3, status: 'classificada' })).resolves
    .toMatchObject({ erro: true, conteudo: expect.stringContaining('Ideia vinculada') });
  await expect(chamar(client, 'posts_create_draft', { ...rascunho, ideia_ids: [] })).resolves
    .toMatchObject({ erro: true, conteudo: expect.stringContaining('sem vaga') });
  expect((await chamar(client, 'posts_get', { id: 1 })).resultado).toMatchObject({
    tema: 'Fiscal ' + marca, status: 'rascunho', ideias: [{ id: 3, status: 'em_pauta', texto: 'Consolidação ' + marca }]
  });
  expect((await chamar(client, 'posts_update', { id: 1, legenda: 'Legenda revisada ' + marca })).resultado)
    .toMatchObject({ legenda: 'Legenda revisada ' + marca, status: 'rascunho' });
  expect((await chamar(client, 'posts_update', { id: 1, status: 'publicado' })).erro).toBe(true);
  expect((await chamar(client, 'week_mark_ready', { semana: '2026-W44' })).resultado).toEqual({ ok: true });
  expect((await chamar(client, 'calendar_get_week', { semana: '2026-W44' })).resultado).toMatchObject({ status: 'pronta' });
}

const raiz = fileURLToPath(new URL('../../../', import.meta.url));
const binario = fileURLToPath(new URL('../dist/main.js', import.meta.url));
const executar = promisify(execFile);

function ambienteStdio(mysql: string, token: string) {
  const db = new URL(mysql);
  return {
    DB_HOST: db.hostname, DB_PORT: db.port || '3306', DB_DATABASE: db.pathname.slice(1),
    DB_USER: decodeURIComponent(db.username), DB_PASSWORD: decodeURIComponent(db.password),
    MCP_TENANT_TOKEN: token
  };
}

export async function verificarInspector(pool: MarketingPool, seed: TenantSeed, mysql: string, inspector: string) {
  const admin = new TenantAdminService(pool);
  const plano = { ...seed.config, semana_padrao: seed.config.semana_padrao.slice(0, 1) };
  const stdio = await admin.create({ ...seed.tenant, slug: 'inspector-stdio' }, plano);
  const httpCtx = await admin.create({ ...seed.tenant, slug: 'inspector-http' }, plano);
  const { token: tokenStdio } = await admin.mcpToken(stdio);
  const { token: tokenHttp } = await admin.mcpToken(httpCtx);
  const http = criarHttpMcp(pool, (token) => admin.resolveToken(token));
  const ambiente = ambienteStdio(mysql, tokenStdio);
  async function invocar(alvo: string[], metodo: string, tool?: string, args: object = {}) {
    const chamada = tool ? ['--tool-name', tool, '--tool-args-json', JSON.stringify(args)] : [];
    const result = await executar(process.execPath,
      [inspector, '--cli', '--format', 'json', '--protocol-era', 'legacy', '--method', metodo, ...chamada, ...alvo],
      { cwd: raiz, windowsHide: true, timeout: 20_000 }
    ).catch((error: { code?: unknown }) => {
      throw new Error('Inspector falhou em ' + (tool ?? metodo) + ' (código ' + String(error.code) + ')');
    });
    const output = JSON.parse(result.stdout) as { result?: unknown };
    return output.result ?? output;
  }
  async function fluxo(alvo: string[]) {
    const listagem = await invocar(alvo, 'tools/list');
    expect(listagem).toMatchObject({ tools: expect.arrayContaining(ferramentas.map((name) => expect.objectContaining({ name }))) });
    const passos: [string, object, object][] = [
      ['plan_get', {}, { markdown: expect.stringContaining('Plano editorial') }],
      ['ideas_add', { texto: 'Ideia alfa' }, { id: 1 }],
      ['ideas_add', { texto: 'Ideia beta' }, { id: 2 }],
      ['ideas_list', { limite: 2 }, { ideias: expect.arrayContaining([expect.objectContaining({ id: 1 })]) }],
      ['ideas_merge', { ids: [1, 2], texto_consolidado: 'Consolidada' }, { id: 3 }],
      ['ideas_update', { id: 3, pilar: 'fiscal' }, { status: 'classificada' }],
      ['calendar_get_week', { semana: '2026-W44' }, { ciclo: 'A' }],
      ['posts_create_draft', { ...rascunho, ideia_ids: [3] }, { post_id: 1 }],
      ['posts_get', { id: 1 }, { status: 'rascunho' }],
      ['posts_update', { id: 1, legenda: 'Revisada' }, { legenda: 'Revisada' }],
      ['week_mark_ready', { semana: '2026-W44' }, { ok: true }],
      ['posts_discard', { id: 1 }, { status: 'descartado' }]
    ];
    for (const [tool, args, dados] of passos) {
      expect(await invocar(alvo, 'tools/call', tool, args)).toMatchObject({ structuredContent: dados });
    }
  }

  try {
    await new Promise<void>((ok, erro) => {
      http.once('error', erro);
      http.listen(0, '127.0.0.1', ok);
    });
    const endereco = http.address();
    if (!endereco || typeof endereco === 'string') throw new Error('Porta MCP indisponível para o Inspector');
    const stdioArgs = Object.entries(ambiente).flatMap(([chave, valor]) => ['-e', chave + '=' + valor]);
    const resultados = await Promise.allSettled([
      fluxo([...stdioArgs, process.execPath, binario]),
      fluxo(['--header', 'Authorization: Bearer ' + tokenHttp, '--server-url', 'http://127.0.0.1:' + endereco.port + '/mcp'])
    ]);
    for (const resultado of resultados) if (resultado.status === 'rejected') throw resultado.reason;
  } finally {
    await new Promise<void>((done) => http.close(() => done()));
  }
}

export async function verificarMcp(pool: MarketingPool, seed: TenantSeed, mysql: string) {
  const admin = new TenantAdminService(pool);
  const plano = { ...seed.config, semana_padrao: seed.config.semana_padrao.slice(0, 1) };
  const a = await admin.create({ ...seed.tenant, slug: 'mcp-a' }, { ...plano, marca: { ...plano.marca, nome: 'Marca A' } });
  const b = await admin.create({ ...seed.tenant, slug: 'mcp-b' }, { ...plano, marca: { ...plano.marca, nome: 'Marca B' } });
  const tokenA = await admin.mcpToken(a);
  const tokenB = await admin.mcpToken(b);
  const http = criarHttpMcp(pool, (token) => admin.resolveToken(token));
  try {
    await new Promise<void>((ok, erro) => {
      http.once('error', erro);
      http.listen(0, '127.0.0.1', ok);
    });
    const endereco = http.address();
    if (!endereco || typeof endereco === 'string') throw new Error('Porta MCP de teste indisponível');
    const url = new URL('http://127.0.0.1:' + endereco.port + '/mcp');
    const alvo = () => new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: 'Bearer ' + tokenA.token } }
    });
    async function post(headers: Record<string, string>, body = '{}') {
      const response = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body
      });
      await response.body?.cancel();
      return response.status;
    }

    expect(await post({})).toBe(401);
    expect(await post({ Authorization: 'Bearer ' + 'x'.repeat(43) })).toBe(401);
    const headers = { Authorization: 'Bearer ' + tokenA.token };
    expect(await post({ ...headers, Origin: 'https://outro.example' })).toBe(403);
    expect(await post(headers, '{')).toBe(400);
    expect(await post(headers, ' '.repeat(140_000))).toBe(413);

    const clientA = await conectar(alvo());
    try {
      await executarFluxo(clientA, 'Marca A');
      const dbA = new TenantScopedRepository(pool, a);
      const dbB = new TenantScopedRepository(pool, b);
      const sqlAuditoria = `SELECT job, entity_id, model FROM tb_decision_log
        WHERE tb_tenant_id = :tb_tenant_id ORDER BY id`;
      const [auditoriaA] = await dbA.execute(sqlAuditoria);
      const [auditoriaB] = await dbB.execute(sqlAuditoria);
      expect(auditoriaB).toEqual([]);
      expect(auditoriaA).toEqual([
        { job: 'ideas_add', entity_id: 1, model: null },
        { job: 'ideas_add', entity_id: 2, model: null },
        { job: 'ideas_merge', entity_id: 3, model: null },
        { job: 'ideas_update', entity_id: 3, model: null },
        { job: 'posts_create_draft', entity_id: 1, model: 'modelo-teste' },
        { job: 'posts_update', entity_id: 1, model: null },
        { job: 'week_mark_ready', entity_id: null, model: null }
      ]);
      expect((await chamar(clientA, 'posts_create_draft', {
        ...rascunho, semana: '2026-W45', ideia_ids: []
      })).resultado).toEqual({ post_id: 2 });
      await dbA.execute(`INSERT INTO tb_post
        (tb_tenant_id, id, week, day, format, series, theme, script_json, caption, created_at, updated_at)
        SELECT tb_tenant_id, 99, week, day, format, series, theme, script_json, caption, created_at, updated_at
        FROM tb_post WHERE tb_tenant_id = :tb_tenant_id AND id = 1`);
      await dbA.execute("UPDATE tb_week SET status = 'aberta' WHERE tb_tenant_id = :tb_tenant_id AND week = :semana",
        { semana: rascunho.semana });
      await expect(chamar(clientA, 'week_mark_ready', { semana: rascunho.semana })).resolves
        .toMatchObject({ erro: true, conteudo: expect.stringContaining('semana-padrão') });
      await expect(chamar(clientA, 'posts_discard', { id: 99 })).resolves
        .toMatchObject({ resultado: { status: 'descartado' } });
      await expect(chamar(clientA, 'week_mark_ready', { semana: rascunho.semana })).resolves
        .toMatchObject({ resultado: { ok: true } });
      if (process.env.MARKETING_TEST_MCP_STDIO === '1') {
        const stdio = new StdioClientTransport({
          command: process.execPath, args: [binario, '--stdio'], cwd: raiz, stderr: 'pipe',
          env: ambienteStdio(mysql, tokenB.token)
        });
        const clientB = await conectar(stdio);
        try {
          await executarFluxo(clientB, 'Marca B');
          expect((await chamar(clientB, 'posts_get', { id: 2 }))).toMatchObject({
            erro: true, conteudo: expect.stringContaining('Post não encontrado')
          });
          expect((await chamar(clientB, 'posts_update', { id: 2, tema: 'Invadir outro cliente' })).erro).toBe(true);
          expect((await chamar(clientA, 'posts_get', { id: 2 })).resultado).toMatchObject({ tema: rascunho.tema });
          expect(await admin.revokeToken(b, tokenB.id)).toBe(true);
          expect((await chamar(clientB, 'plan_get'))).toMatchObject({
            erro: true, conteudo: expect.stringContaining('Token MCP inválido ou inativo')
          });
        } finally {
          await clientB.close();
        }
      }

      const tokenOutro = await admin.mcpToken(b);
      const clientOutro = await conectar(new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: 'Bearer ' + tokenOutro.token } }
      }));
      try {
        expect((await chamar(clientOutro, 'plan_get')).resultado?.markdown).toContain('Marca B');
        expect((await chamar(clientOutro, 'posts_get', { id: 2 })).erro).toBe(true);
      } finally {
        await clientOutro.close();
      }
      await admin.suspend(a);
      expect(await post(headers)).toBe(401);
    } finally {
      await clientA.close();
    }
  } finally {
    await new Promise<void>((done) => http.close(() => done()));
  }
}
