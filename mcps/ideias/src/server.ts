import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ErrorCode, McpError, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  ConfigService, CriarIdeiaSchema, CriarPostSchema, EditarIdeiaSchema, EditarPostSchema, FiltrarIdeiasSchema,
  IdeiaService, PostService, SemanaService, idEditorial, type Ideia, type MarketingPool, type TenantContext
} from '@setes/marketing-core';
import { planoUri, renderizarPlano } from './plano.js';

const semana = z.string().regex(/^\d{4}-W\d{2}$/, 'Use uma semana ISO AAAA-WSS');
const data = z.string().datetime({ offset: true });
const modeloMcp = z.string().trim().min(1).max(40).optional()
  .describe('Identificador do modelo, quando o cliente souber');
const filtros = FiltrarIdeiasSchema.extend({
  desde: z.union([data, z.string().date()]).optional()
});

const errosDeRegra = new Set([
  'Token MCP inválido ou inativo', 'Cliente suspenso', 'Cliente não encontrado', 'Configuração ativa não encontrada',
  'Ideia não encontrada', 'Post não encontrado', 'Semana ISO inválida', 'Pilar fora do plano editorial',
  'Público fora do plano editorial', 'Série fora do plano editorial', 'Palavra-chave fora do plano editorial',
  'Dia e formato fora da semana-padrão', 'Limite semanal de posts atingido', 'Limite mensal de ideias atingido',
  'Semana precisa estar aberta', 'IDs de ideias repetidos', 'Informe um campo para editar',
  'A mesclagem exige ideias capturadas ou classificadas', 'Classificação exige um pilar',
  'Ideia usada não pode ser editada', 'A semana precisa de um rascunho para cada posição da semana-padrão',
  'A série precisa pertencer ao pilar', 'Ideia vinculada a um post ativo', 'Dia e formato sem vaga na semana-padrão',
  'A semana precisa ter um resumo com falha', 'A ideia não tem arte aprovada',
  'A arte aprovada exige o formato carrossel', 'A ideia da arte precisa estar vinculada ao post',
  'Informe série, roteiro e legenda ou uma arte aprovada', 'Série, roteiro, legenda e palavra-chave vêm da arte aprovada'
]);

function erroSeguro(error: unknown): string {
  if (error instanceof z.ZodError) {
    const campos = error.issues.map(({ path }) => path.join('.') || 'argumentos').join(', ');
    return 'Confira o formato dos campos: ' + campos;
  }
  if (error instanceof Error && (errosDeRegra.has(error.message) ||
    /^Transição inválida: [a-z_]+ → [a-z_]+$/.test(error.message))) return error.message;
  return 'Não foi possível concluir a operação.';
}

function ideiaResumida(ideia: Ideia) {
  const { id, resumo, pilar, publico, serie, urgente, status, criadaEm } = ideia;
  return { id, resumo, pilar, publico, serie, urgente, status, data: criadaEm.toISOString() };
}

type Autorizar = () => Promise<TenantContext | undefined>;
type Saida = { dados: Record<string, unknown>; texto?: string };

export function criarMcp(pool: MarketingPool, autorizar: Autorizar) {
  const server = new McpServer({ name: 'setes-ideias-mcp', version: '0.1.0' }, {
    instructions: 'Use IDs do plano editorial. As ferramentas registram ideias e rascunhos. Semana pronta indica que os rascunhos estão disponíveis para revisão humana.'
  });
  const ideias = new IdeiaService(pool);
  const posts = new PostService(pool);
  const calendario = new SemanaService(pool);
  const planos = new ConfigService(pool);

  async function contexto(): Promise<TenantContext> {
    const autorizado = await autorizar();
    if (!autorizado) throw new Error('Token MCP inválido ou inativo');
    return autorizado;
  }

  function registrar<S extends z.AnyZodObject>(
    nome: string, descricao: string, schema: S, leitura: boolean,
    usar: (ctx: TenantContext, args: z.output<S>) => Promise<Saida>
  ) {
    const inputSchema: z.AnyZodObject = schema;
    server.registerTool(nome, {
      description: descricao,
      inputSchema,
      annotations: { readOnlyHint: leitura, destructiveHint: nome === 'posts_discard', openWorldHint: false }
    }, async (args: unknown): Promise<CallToolResult> => {
      try {
        const resultado = await usar(await contexto(), schema.parse(args));
        const json = JSON.stringify(resultado.dados);
        return {
          content: [{ type: 'text', text: resultado.texto ?? json }],
          structuredContent: JSON.parse(json) as Record<string, unknown>
        };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: erroSeguro(error) }] };
      }
    });
  }

  registrar('ideas_add', 'Registre uma nova ideia manual para classificação.', CriarIdeiaSchema.extend({ modelo: modeloMcp }), false,
    async (ctx, { modelo, ...args }) => {
      const { id } = await ideias.criar(ctx, args, { modelo });
      return { dados: { id } };
    });

  registrar('ideas_list', 'Liste até 50 ideias. As urgentes vêm primeiro. Use data ISO no filtro desde.', filtros, true,
    async (ctx, { desde, ...args }) => {
      if (args.pilar || args.publico) {
        const { config } = await planos.ativa(ctx);
        if (args.pilar && !config.pilares.some(({ id }) => id === args.pilar)) throw new Error('Pilar fora do plano editorial');
        if (args.publico && !config.publicos.some(({ id }) => id === args.publico)) throw new Error('Público fora do plano editorial');
      }
      const lista = await ideias.listar(ctx, { ...args, ...(desde ? { desde: new Date(desde) } : {}) });
      return { dados: { ideias: lista.map(ideiaResumida) } };
    });

  registrar('ideas_update', 'Atualize a classificação, urgência ou status editorial de uma ideia.',
    EditarIdeiaSchema.omit({ resumo: true }).extend({ id: idEditorial, modelo: modeloMcp }), false,
    async (ctx, { id, modelo, ...args }) => ({ dados: await ideias.editar(ctx, id, args, { modelo }) }));

  registrar('ideas_merge', 'Consolide duas ou mais ideias em uma nova ideia. As originais passam a usadas.',
    z.object({ ids: z.array(idEditorial).min(2).max(50), texto_consolidado: CriarIdeiaSchema.shape.texto, modelo: modeloMcp }).strict(),
    false, async (ctx, { ids, texto_consolidado, modelo }) => {
      const { id } = await ideias.mesclar(ctx, ids, texto_consolidado, { modelo });
      return { dados: { id } };
    });

  registrar('posts_create_draft', 'Crie um rascunho editorial e vincule as ideias usadas. Use o calendário e o plano como referência. Para uma ideia com arte aprovada, informe arte_ideia_id no lugar de série, roteiro, legenda e palavra-chave.',
    CriarPostSchema.extend({ semana, modelo: modeloMcp }), false, async (ctx, { modelo, ...args }) => {
      const { id } = await posts.criarRascunho(ctx, args, { modelo });
      return { dados: { post_id: id } };
    });

  registrar('posts_get', 'Leia um post completo e as ideias vinculadas.', z.object({ id: idEditorial }).strict(),
    true, async (ctx, { id }) => ({ dados: await posts.obter(ctx, id) }));

  registrar('posts_update', 'Edite o conteúdo de um post. Se já saiu de rascunho, gere nova versão em rascunho. Use arte_ideia_id para ligar a arte aprovada de uma ideia do post.',
    EditarPostSchema.extend({ id: idEditorial, modelo: modeloMcp }), false,
    async (ctx, { id, modelo, ...args }) => ({ dados: await posts.editar(ctx, id, args, { modelo }) }));

  registrar('posts_discard', 'Descarte um post quando o editor confirmar. Libera a posição e as ideias sem outro vínculo ativo.',
    z.object({ id: idEditorial, modelo: modeloMcp }).strict(), false,
    async (ctx, { id, modelo }) => ({ dados: await posts.descartar(ctx, id, { modelo }) }));

  registrar('calendar_get_week', 'Veja o ciclo, o tema e a pauta aprovada, os rascunhos e até 15 ideias candidatas. O padrão é a próxima semana. Se a pauta trouxer conferir, resolva isso com o usuário antes de escrever.',
    z.object({ semana: semana.optional() }).strict(), true, async (ctx, args) => {
      const { candidatas, ...agenda } = await calendario.obter(ctx, args.semana);
      return { dados: { ...agenda, candidatas: candidatas.map((ideia) => ({
        ...ideiaResumida(ideia), arte_aprovada: ideia.arteAprovada, trecho: (ideia.transcricao ?? ideia.texto)?.slice(0, 500) ?? null
      })) } };
    });

  registrar('plan_get', 'Leia o plano editorial do cliente em Markdown.', z.object({}).strict(), true, async (ctx) => {
    const markdown = renderizarPlano(await planos.ativa(ctx));
    return { dados: { markdown }, texto: markdown };
  });

  registrar('week_mark_ready', 'Marque a semana pronta para revisão humana ou solicite reenvio de um resumo com falha.',
    z.object({ semana, modelo: modeloMcp, reenviar_resumo: z.boolean().optional() }).strict(), false,
    async (ctx, args) => ({
      dados: await calendario.marcarPronta(ctx, args.semana, { modelo: args.modelo }, args.reenviar_resumo)
    }));

  server.registerResource('plano-editorial', planoUri, {
    title: 'Plano editorial', description: 'Configuração editorial ativa do cliente', mimeType: 'text/markdown'
  }, async (uri) => {
    try {
      const text = renderizarPlano(await planos.ativa(await contexto()));
      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text }] };
    } catch (error) {
      throw new McpError(ErrorCode.InvalidRequest, erroSeguro(error));
    }
  });
  return server;
}
