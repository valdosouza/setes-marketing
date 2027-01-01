import { expect } from 'vitest';
import {
  CarrosselService, IdeiaService, PostService, PropostaService, SemanaService, TenantAdminService, TenantScopedRepository,
  VinculoCanalService, type ImagensCarrossel, type MarketingPool, type TenantSeed
} from '@setes/marketing-core';
import { conteudoCarrossel } from './conteudo-carrossel.js';

// Liga o post à versão exata da arte aprovada e protege o conteúdo contra uma segunda cópia.
export async function verificarArteNoPost(pool: MarketingPool, seed: TenantSeed) {
  const admin = new TenantAdminService(pool);
  const context = await admin.create({ ...seed.tenant, slug: 'arte-no-post' }, seed.config);
  const db = new TenantScopedRepository(pool, context);
  const vinculos = new VinculoCanalService(pool);
  expect(await vinculos.vincular('telegram', '480001', (await admin.linkCode(context)).code)).toBe(true);
  const aprovador = await vinculos.resolver('telegram', '480001');
  if (!aprovador) throw new Error('Vínculo de teste ausente');
  const ideias = new IdeiaService(pool);
  const posts = new PostService(pool);
  const semanas = new SemanaService(pool);
  const artes = new CarrosselService(pool);
  const consumo = { job: 'gerar_carrossel', provedor: 'openai' as const, modelo: 'modelo-simulado', custo_usd: 0.0001 };
  const legenda = 'Explicação. '.repeat(110) + 'Mande NOTA no direct.';
  expect(legenda.length).toBeGreaterThan(900);
  const texto = { gancho: 'Nota sem susto', destaque: 'sem susto', pergunta: 'Quer ver um exemplo?', legenda };
  const imagens = [1, 2].map(() => ({
    caminho: context.tenantId + '/' + 'b'.repeat(64) + '.png', sha256: 'b'.repeat(64), largura: 1080, altura: 1350
  })) as ImagensCarrossel;

  async function novaIdeia() {
    const { id } = await ideias.criar(context, { texto: 'Nota fiscal na reforma' });
    // A série de Reel leva à série de carrossel do mesmo pilar.
    await ideias.editar(context, id, { pilar: 'fiscal', publico: 'lojista', serie: 'reforma_60' });
    return id;
  }
  async function entregar(id: number, revisao: number) {
    const ref = { id, revisao };
    const item = await artes.preparar(context, ref);
    if (item?.etapa !== 'gerar') throw new Error('Esperava gerar a arte');
    expect(item.base).toEqual({ pilar: 'fiscal', serie: 'Nota sem susto', serie_id: 'nota_sem_susto', palavra: 'NOTA' });
    expect(await artes.registrarRoteiro(context, ref, item.base, texto, consumo)).toBe(false);
    expect(await artes.registrarRoteiro(context, ref, item.base, { ...texto, ...conteudoCarrossel }, consumo)).toBe(true);
    expect(await artes.registrarImagens(context, ref, imagens)).toBe(true);
    expect(await artes.confirmarEnvio(context, ref, aprovador!.id, 2)).toBe(true);
    await artes.finalizar(context, ref, false);
    return item.pedido;
  }

  // Um ajuste cuja geração falha volta na tentativa seguinte.
  const primeira = await novaIdeia();
  await artes.solicitar(aprovador, primeira);
  await entregar(primeira, 1);
  await artes.decidir(aprovador, { id: primeira, revisao: 1 }, 'ajustar');
  await artes.ajustar(aprovador, { id: primeira, revisao: 1 }, 'Troque o exemplo');
  await artes.finalizar(context, { id: primeira, revisao: 2 }, true);
  expect(await artes.solicitar(aprovador, primeira)).toContain('Solicitei');
  const pedido = await entregar(primeira, 3);
  expect(pedido).toMatchObject({ ajuste: 'Troque o exemplo', anterior: { gancho: texto.gancho } });
  const [datas] = await db.execute(
    'SELECT ABS(TIMESTAMPDIFF(MINUTE, created_at, UTC_TIMESTAMP())) AS atraso FROM tb_idea_carousel WHERE tb_tenant_id = :tb_tenant_id'
  );
  expect((datas as { atraso: number }[]).every(({ atraso }) => atraso < 2)).toBe(true);

  const comArte = { semana: '2026-W44', dia: 'quarta', formato: 'carrossel' as const, tema: 'Nota', ideia_ids: [primeira],
    arte_ideia_id: primeira };
  await expect(posts.criarRascunho(context, comArte)).rejects.toThrow('A ideia não tem arte aprovada');
  // Uma arte do formato antigo, com capa e slide final, continua valendo.
  await db.execute("UPDATE tb_idea_carousel SET script_json = JSON_REMOVE(script_json, '$.slides', '$.figura') " +
    'WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = :id AND version = 3', { id: primeira });
  expect(await artes.decidir(aprovador, { id: primeira, revisao: 3 }, 'aprovar')).toMatchObject({ mensagem: 'Arte aprovada.' });
  expect((await semanas.obter(context, '2026-W44')).candidatas).toMatchObject([{ id: primeira, arteAprovada: true }]);
  await expect(posts.criarRascunho(context, { ...comArte, legenda: 'Outra legenda' })).rejects.toThrow(/vêm da arte aprovada/);
  await expect(posts.criarRascunho(context, { ...comArte, dia: 'segunda', formato: 'reel' })).rejects.toThrow(/exige o formato carrossel/);
  await expect(posts.criarRascunho(context, { ...comArte, arte_ideia_id: undefined })).rejects.toThrow(/Informe série, roteiro e legenda/);

  const post = await posts.criarRascunho(context, comArte);
  const esperado = { arte: { ideia_id: primeira, versao: 3 }, serie: 'nota_sem_susto', palavra_chave: 'NOTA', legenda,
    roteiro: { gancho: texto.gancho, destaque: texto.destaque, pergunta: texto.pergunta } };
  expect(post).toMatchObject(esperado);
  const [gravado] = await db.execute(
    'SELECT script_json, caption, keyword FROM tb_post WHERE tb_tenant_id = :tb_tenant_id AND id = :id', { id: post.id }
  );
  expect(gravado).toEqual([{ script_json: null, caption: null, keyword: null }]);
  await expect(posts.editar(context, post.id, { legenda: 'Outra legenda' })).rejects.toThrow(/vêm da arte aprovada/);
  await expect(posts.editar(context, post.id, { dia: 'segunda', formato: 'reel' })).rejects.toThrow(/exige o formato carrossel/);
  expect(await posts.editar(context, post.id, { tema: 'Nota na reforma' })).toMatchObject({ ...esperado, tema: 'Nota na reforma' });

  // A ideia entra na semana com roteiro escrito à mão e a arte é aprovada depois.
  const segunda = await novaIdeia();
  await artes.solicitar(aprovador, segunda);
  await entregar(segunda, 1);
  const manual = await posts.criarRascunho(context, {
    semana: '2026-W44', dia: 'sexta', formato: 'carrossel', serie: 'nota_sem_susto', tema: 'Manual', legenda: 'À mão',
    roteiro: { slides: [{ titulo: 'Capa', corpo: 'Um' }, { titulo: 'Final', corpo: 'Dois' }] }, ideia_ids: [segunda]
  });
  expect(manual.arte).toBeNull();
  expect(await artes.decidir(aprovador, { id: segunda, revisao: 1 }, 'aprovar')).toMatchObject({ mensagem: 'Arte aprovada.' });
  await expect(posts.editar(context, manual.id, { arte_ideia_id: primeira })).rejects.toThrow(/vinculada ao post/);
  expect(await posts.editar(context, manual.id, { arte_ideia_id: segunda }))
    .toMatchObject({ ...esperado, arte: { ideia_id: segunda, versao: 1 }, tema: 'Manual' });

  // O texto aprovado na proposta não muda: a geração só acrescenta a figura e os slides do meio.
  const terceira = await novaIdeia();
  await db.execute('INSERT INTO tb_idea_proposal (tb_tenant_id, tb_idea_id, status, options_json, chosen_option, created_at, updated_at) ' +
    "VALUES (:tb_tenant_id, :id, 'aprovada', :opcoes, 'B', UTC_TIMESTAMP(), UTC_TIMESTAMP())", { id: terceira, opcoes: JSON.stringify([
    { gancho: 'Opção A', texto: 'A', legenda: 'A' }, { gancho: 'Confira o cadastro antes', texto: 'B', legenda: 'Legenda aprovada' }]) });
  expect(await artes.solicitar(aprovador, terceira, true, 'Qual erro aparece aí?')).toContain('Solicitei');
  const daProposta = { id: terceira, revisao: 1 };
  const aGerar = await artes.preparar(context, daProposta);
  if (aGerar?.etapa !== 'gerar') throw new Error('Esperava gerar os slides');
  const aprovado = { gancho: 'Confira o cadastro antes', pergunta: 'Qual erro aparece aí?', legenda: 'Legenda aprovada' };
  expect(aGerar.pedido.aprovado).toEqual(aprovado);
  expect(await artes.registrarRoteiro(context, daProposta, aGerar.base, { ...texto, ...conteudoCarrossel }, consumo)).toBe(true);
  expect(await artes.preparar(context, daProposta)).toMatchObject({ etapa: 'renderizar', roteiro: { ...aprovado, ...conteudoCarrossel } });

  // O banco recusa sozinho estado inventado, referência inexistente e vínculo incompleto.
  const alvo = ' WHERE tb_tenant_id = :tb_tenant_id AND id = ' + manual.id;
  for (const [sql, code] of [
    ["UPDATE tb_post SET status = 'inventado'" + alvo, 'ER_CHECK_CONSTRAINT_VIOLATED'],
    ["UPDATE tb_post SET status = 'Rascunho'" + alvo, 'ER_CHECK_CONSTRAINT_VIOLATED'],
    ['UPDATE tb_post SET tb_idea_carousel_version = NULL' + alvo, 'ER_CHECK_CONSTRAINT_VIOLATED'],
    ['UPDATE tb_post SET tb_idea_carousel_version = 99' + alvo, 'ER_NO_REFERENCED_ROW_2'],
    ['INSERT INTO tb_post_has_idea (tb_tenant_id, tb_post_id, tb_idea_id, created_at, updated_at) ' +
      'VALUES (:tb_tenant_id, 999, 888, UTC_TIMESTAMP(), UTC_TIMESTAMP())', 'ER_NO_REFERENCED_ROW_2']
  ] as const) await expect(db.execute(sql)).rejects.toMatchObject({ code });

  // A recusa diz o motivo certo, no texto e na arte.
  const propostas = new PropostaService(pool);
  const nova = (await ideias.criar(context, { texto: 'Ainda sem classificação' })).id;
  const descartada = await novaIdeia();
  await ideias.editar(context, descartada, { status: 'descartada' });
  for (const [id, motivo] of [
    [999, 'Não encontrei a ideia #999. Mande /ideias para ver os números.'],
    [nova, 'A ideia #' + nova + ' ainda não foi classificada. Mande /ideias para acompanhar.'],
    [descartada, 'A ideia #' + descartada + ' foi descartada.']
  ] as const) {
    expect(await artes.solicitar(aprovador, id)).toBe(motivo);
    expect(await propostas.solicitar(aprovador, id)).toBe(motivo);
  }

  // Cliente sem modelo de arte configurado não gera arte.
  await admin.setConfig(context, { ...seed.config, arte: undefined });
  expect(await artes.solicitar(aprovador, await novaIdeia())).toContain('não está habilitado');
}
