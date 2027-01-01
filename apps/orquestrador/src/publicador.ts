import { setTimeout as esperar } from 'node:timers/promises';
import type { criarRenderArte } from '@setes/captura/arte';
import { FalhaInstagram, Instagram } from '@setes/captura/instagram';
import type { criarImagensPublicas } from '@setes/captura/publico';
import type {
  CanalMensagem, ConexaoService, PedidoPublicacao, PostPublicado, ProcessamentoService, TenantContext
} from '@setes/marketing-core';

const dia = 24 * 60 * 60 * 1000;

/** Publica o carrossel uma vez só: antes de repetir qualquer coisa, pergunta ao Instagram se o envio anterior já saiu. */
export function criarPublicador(opcoes: {
  conexoes: ConexaoService;
  render: Pick<ReturnType<typeof criarRenderArte>, 'carregar' | 'paraJpeg'>;
  imagens: ReturnType<typeof criarImagensPublicas>;
  requisitar?: typeof fetch;
  intervaloMs?: number;
}) {
  const intervalo = opcoes.intervaloMs ?? 3000;

  async function esperarPronto(instagram: Instagram, container: string) {
    for (let consulta = 0; consulta < 10; consulta += 1) {
      const situacao = await instagram.situacao(container);
      if (situacao === 'FINISHED') return;
      if (situacao !== 'IN_PROGRESS') throw new FalhaInstagram('instagram');
      await esperar(intervalo);
    }
    throw new FalhaInstagram('instagram');
  }

  async function executar(
    context: TenantContext, pedido: PedidoPublicacao, conexao: { token: string; conta: string },
    guardar: (container: string | null) => Promise<boolean>
  ): Promise<PostPublicado | undefined> {
    const instagram = new Instagram(conexao.token, opcoes.requisitar);
    // O post já está no ar: não achar o link não pode virar uma falha, que levaria a publicar de novo.
    const jaNoAr = async () => await instagram.localizar(conexao.conta, pedido.legenda).catch(() => undefined) ??
      { midia: null, link: null };
    let container = pedido.container;
    if (container) {
      const situacao = await instagram.situacao(container);
      if (situacao === 'PUBLISHED') return jaNoAr();
      // Nesses dois estados o próprio Instagram garante que o envio não foi publicado.
      if (situacao === 'EXPIRED' || situacao === 'ERROR') {
        if (!(await guardar(null))) return undefined;
        container = null;
      }
    }
    if (!pedido.vale) throw new FalhaInstagram('ideia');
    if (!container) {
      const jpegs = await opcoes.render.paraJpeg(await opcoes.render.carregar(context, pedido.imagens));
      const expostas = await opcoes.imagens.expor(jpegs);
      try {
        const itens: string[] = [];
        for (const url of expostas.urls) itens.push(await instagram.criarImagem(conexao.conta, url));
        for (const item of itens) await esperarPronto(instagram, item);
        container = await instagram.criarCarrossel(conexao.conta, itens, pedido.legenda);
      } finally {
        await expostas.remover();
      }
      if (!(await guardar(container))) return undefined;
    }
    await esperarPronto(instagram, container);
    let midia: string;
    try {
      midia = await instagram.publicar(conexao.conta, container);
    } catch (error) {
      // A resposta pode ter se perdido depois de o post sair.
      if (await instagram.situacao(container).catch(() => undefined) === 'PUBLISHED') return jaNoAr();
      throw error;
    }
    return { midia, link: await instagram.link(midia).catch(() => null) };
  }

  return {
    async publicar(context: TenantContext, pedido: PedidoPublicacao, guardar: (container: string | null) => Promise<boolean>) {
      const conexao = await opcoes.conexoes.obter(context);
      if (!conexao) throw new FalhaInstagram('autorizacao');
      try {
        return await executar(context, pedido, conexao, guardar);
      } catch (error) {
        if (error instanceof FalhaInstagram && error.codigo === 190) await opcoes.conexoes.invalidar(context);
        throw error;
      }
    }
  };
}

/** Renova as autorizações que vencem em até 30 dias. Roda no início e a cada seis horas. */
export async function renovarAutorizacoes(opcoes: {
  clientes: Pick<ProcessamentoService, 'clientesAtivos' | 'chats'>; conexoes: ConexaoService;
  canal: Pick<CanalMensagem, 'enviar'>; requisitar?: typeof fetch; erro?: (mensagem: string) => void;
}): Promise<void> {
  for (const context of await opcoes.clientes.clientesAtivos()) {
    try {
      const conexao = await opcoes.conexoes.obter(context);
      const agora = Date.now();
      if (!conexao || conexao.expiraEm.getTime() - agora > 30 * dia || agora - conexao.atualizadaEm.getTime() < dia) continue;
      try {
        const nova = await new Instagram(conexao.token, opcoes.requisitar).renovar();
        await opcoes.conexoes.salvar(context, { ...nova, conta: conexao.conta });
      } catch (error) {
        if (!(error instanceof FalhaInstagram) || error.codigo !== 190) throw error;
        await opcoes.conexoes.invalidar(context);
        for (const chat of await opcoes.clientes.chats(context, true)) {
          await opcoes.canal.enviar(chat, 'A autorização do Instagram venceu. Para voltar a publicar, ela precisa ser refeita.');
        }
      }
    } catch {
      (opcoes.erro ?? ((mensagem: string) => console.error(mensagem)))(
        'Falha ao renovar a autorização do Instagram (cliente ' + context.tenantId + '). Nova tentativa em seis horas.');
    }
  }
}
