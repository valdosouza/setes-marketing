import { DelayedError, Queue, UnrecoverableError, Worker, type ConnectionOptions } from 'bullmq';
import { z } from 'zod';
import type { MarketingPool, CanalMensagem, Tarefa, TarefaProposta, TarefaCarrossel, TarefaPublicacao, TarefaAgenda } from '@setes/marketing-core';
import { AgendaService, CarrosselService, formatarPropostas, ProcessamentoService, PropostaService, PublicacaoService, LimiteIdeiasAtingido, TenantContext } from '@setes/marketing-core';
import type { criarRenderArte } from '@setes/captura/arte';
import { FalhaInstagram } from '@setes/captura/instagram';
import type { Telegram } from '@setes/captura/telegram';
import type { criarPublicador } from './publicador.js';
import type { Provedores } from './provedores.js';

const id = z.number().int().positive().max(2_147_483_647);
type TarefaFila = Tarefa | TarefaProposta | TarefaCarrossel | TarefaPublicacao | TarefaAgenda;
const tarefaSchema = z.union([
  z.object({ tipo: z.literal('publicar_arte'), tenant_id: id, id, revisao: id, tentativa: id }),
  z.object({ tipo: z.literal('avisar_agenda'), tenant_id: id, semana: z.string().regex(/^\d{4}-W\d{2}$/), revisao: id }),
  z.object({ tipo: z.literal('encerrar_post'), tenant_id: id, id, revisao: id }),
  z.object({ tipo: z.literal('gerar_carrossel'), tenant_id: id, id, revisao: id }),
  z.object({ tipo: z.literal('gerar_propostas'), tenant_id: id, id, revisao: id }),
  z.object({ tipo: z.enum(['transcrever', 'classificar_ideia']), tenant_id: id, id, revisao: id }),
  z.object({ tipo: z.literal('enviar_resumo_semana'), tenant_id: id, semana: z.string().regex(/^\d{4}-W\d{2}$/), revisao: id,
    tentativa: z.number().int().nonnegative().optional() })
]);
const jobSchema = z.union([
  tarefaSchema, z.object({ tipo: z.literal('notificar_falha'), tenant_id: id, tarefa: tarefaSchema })
]);
const queueName = 'marketing';

function jobId(tarefa: TarefaFila): string {
  const alvo = 'semana' in tarefa ? tarefa.semana : tarefa.id;
  const partes = [tarefa.tipo, tarefa.tenant_id, alvo, tarefa.revisao];
  if ('tentativa' in tarefa && tarefa.tentativa) partes.push(tarefa.tentativa);
  return partes.join('-');
}

export function conexaoRedis(redisUrl: string, worker: boolean): ConnectionOptions {
  const url = new URL(redisUrl);
  const db = url.pathname.slice(1) || '0';
  if (!['redis:', 'rediss:'].includes(url.protocol) || !/^\d{1,2}$/.test(db)) throw new Error('REDIS_URL inválida');
  return {
    host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || 6379), db: Number(db),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: worker ? null : 1
  };
}

async function executarComTrava<T>(pool: MarketingPool, idTenant: number, executar: () => Promise<T>) {
  const connection = await pool.getConnection();
  let descartarSessao = true;
  try {
    const chave = "CONCAT('sm-worker-', LEFT(SHA2(DATABASE(),256),32), '-', ?)";
    const sql = 'SELECT GET_LOCK(' + chave + ', 0) AS ok';
    const [rows] = await connection.execute(sql, [String(idTenant)]);
    const resultado = z.array(z.object({ ok: z.number().nullable() })).parse(rows)[0]?.ok;
    if (resultado === 0) {
      descartarSessao = false;
      return { ocupado: true } as const;
    }
    if (resultado !== 1) throw new Error('Trava de processamento indisponível');
    try {
      return { ocupado: false, valor: await executar() } as const;
    } finally {
      // Encerrar a sessão também libera a trava em caso de falha de conexão.
      await connection.execute('DO RELEASE_LOCK(' + chave + ')', [String(idTenant)]);
      descartarSessao = false;
    }
  } finally {
    if (descartarSessao) connection.destroy();
    else connection.release();
  }
}

function blocosResumo(semana: string, posts: { dia: string; serie: string; tema: string }[]): string[] {
  const blocos: string[] = [];
  const titulo = 'Resumo da semana ' + semana;
  let atual = titulo;
  for (const post of posts) {
    const linha = '\n' + post.dia + ' · ' + post.serie + ' · ' + post.tema;
    if (atual.length + linha.length > 3900) {
      blocos.push(atual);
      atual = titulo;
    }
    atual += linha;
  }
  blocos.push(atual);
  return blocos;
}

export function criarFila(opcoes: {
  pool: MarketingPool; redis: string; prefixo: string; provedores: Provedores; canal: Pick<CanalMensagem, 'enviar'>;
  gerarAutomaticamente?: boolean;
  somenteArteDaIdeia?: number;
  arte?: { render: ReturnType<typeof criarRenderArte>; telegram: Pick<Telegram, 'enviarAlbum' | 'enviarDecisoes' | 'oferecerPublicacao'> };
  publicador?: ReturnType<typeof criarPublicador>;
  atrasoMs?: number;
  agora?: () => Date;
  erro?: (mensagem: string) => void;
}) {
  const service = new ProcessamentoService(opcoes.pool);
  const propostas = new PropostaService(opcoes.pool);
  const carrosseis = new CarrosselService(opcoes.pool);
  const publicacoes = new PublicacaoService(opcoes.pool);
  const agora = opcoes.agora ?? (() => new Date());
  const agendas = new AgendaService(opcoes.pool, agora);
  const atraso = opcoes.atrasoMs ?? 2000;
  const defaults = {
    attempts: 3, backoff: { type: 'exponential', delay: atraso },
    removeOnComplete: true, removeOnFail: { age: 86_400 }, stackTraceLimit: 0
  };
  const reportar = opcoes.erro ?? ((mensagem: string) => console.error(mensagem));
  const queue = new Queue(queueName, {
    prefix: opcoes.prefixo, connection: conexaoRedis(opcoes.redis, false), defaultJobOptions: defaults
  });
  queue.on('error', () => reportar('Redis indisponível para agendar tarefas'));

  async function agendar(tarefa: Tarefa) {
    await queue.add(tarefa.tipo, tarefa, { jobId: jobId(tarefa) });
  }

  async function enviar(tarefa: TarefaFila, textos: string[], somenteAprovadores: boolean) {
    const context = TenantContext.create(tarefa.tenant_id);
    for (const chat of await service.chats(context, somenteAprovadores)) {
      for (const texto of textos) await opcoes.canal.enviar(chat, texto);
    }
  }

  async function processarPropostas(tarefa: TarefaProposta, context: TenantContext) {
    let item = await propostas.preparar(context, tarefa);
    if (!item) return;
    if (item.etapa === 'gerar') {
      if (!opcoes.provedores.gerarOpcoes) throw new UnrecoverableError('Geração indisponível');
      const resposta = await opcoes.provedores.gerarOpcoes(item.config, item.ideia);
      if (!(await propostas.registrar(context, tarefa, item.hash, resposta.dados, resposta.consumo))) {
        throw new Error('Não foi possível gravar as duas propostas');
      }
      item = await propostas.preparar(context, tarefa);
    }
    if (!item) return;
    if (item.etapa !== 'entregar') throw new UnrecoverableError('Proposta sem ideia válida ou sem aprovador');
    const texto = formatarPropostas(tarefa.id, tarefa.revisao, item.opcoes);
    let falhou = false;
    for (const destino of item.destinos) {
      try { await opcoes.canal.enviar(destino.chat_id, texto); } catch {
        falhou = true;
        continue;
      }
      await propostas.confirmarEnvio(context, tarefa, destino.id);
    }
    if (falhou) throw new Error('Falha ao enviar propostas');
    await propostas.finalizar(context, tarefa, false);
  }

  async function processarCarrossel(tarefa: TarefaCarrossel, context: TenantContext) {
    const arte = opcoes.arte;
    if (!arte) throw new UnrecoverableError('Arte indisponível');
    let item = await carrosseis.preparar(context, tarefa);
    if (!item) return;
    if (item.etapa === 'gerar') {
      if (!opcoes.provedores.gerarCarrossel) throw new UnrecoverableError('Geração de arte indisponível');
      let gravado = false;
      for (const corrigir of [false, true]) {
        const resposta = await opcoes.provedores.gerarCarrossel(item.pedido, corrigir);
        if (await carrosseis.registrarRoteiro(context, tarefa, item.base, resposta.dados, resposta.consumo)) {
          gravado = true;
          break;
        }
      }
      if (!gravado) throw new UnrecoverableError('Roteiro fora do formato');
      item = await carrosseis.preparar(context, tarefa);
    }
    if (item?.etapa === 'renderizar') {
      const imagens = await arte.render.criar(context, tarefa.id, tarefa.revisao, item.roteiro);
      if (!(await carrosseis.registrarImagens(context, tarefa, imagens))) return;
      item = await carrosseis.preparar(context, tarefa);
    }
    if (!item) return;
    if (item.etapa !== 'entregar' || !item.destinos.length) throw new UnrecoverableError('Arte sem ideia válida ou sem aprovador');
    const imagens = await arte.render.carregar(context, item.imagens);
    for (const destino of item.destinos) {
      if (destino.progresso === 2) continue;
      if (destino.progresso === 0) {
        await arte.telegram.enviarAlbum(destino.chat, imagens);
        if (!(await carrosseis.confirmarEnvio(context, tarefa, destino.id, 1))) return;
      }
      const titulo = 'Arte da ideia #' + tarefa.id + ' · versão ' + tarefa.revisao +
        (item.quando ? '\nSe você aprovar, sai ' + item.quando + '.' : '');
      await arte.telegram.enviarDecisoes(destino.chat, titulo + '\n\n' + item.roteiro.legenda, tarefa.id, tarefa.revisao);
      if (!(await carrosseis.confirmarEnvio(context, tarefa, destino.id, 2))) return;
    }
    await carrosseis.finalizar(context, tarefa, false);
  }

  async function processarPublicacao(tarefa: TarefaPublicacao, context: TenantContext) {
    let item = await publicacoes.preparar(context, tarefa);
    if (item?.etapa === 'publicar') {
      if (!opcoes.publicador) throw new FalhaInstagram('configuracao');
      const post = await opcoes.publicador.publicar(context, item.pedido,
        (container) => publicacoes.guardarContainer(context, tarefa, container));
      if (!post) return;
      await publicacoes.confirmar(context, tarefa, post);
      item = await publicacoes.preparar(context, tarefa);
    }
    if (item?.etapa !== 'avisar') return;
    const texto = 'A arte da ideia #' + tarefa.id + ' está no Instagram.' + (item.link ? '\n' + item.link : ' Confira no perfil.');
    const chats = await service.chats(context, true);
    const envios = await Promise.allSettled(chats.map((chat) => opcoes.canal.enviar(chat, texto)));
    if (chats.length && envios.every(({ status }) => status === 'rejected')) throw new Error('Falha ao avisar a publicação');
    await publicacoes.avisada(context, tarefa);
  }

  async function avisarFalhaNaPublicacao(tarefa: TarefaPublicacao, context: TenantContext) {
    const texto = await publicacoes.textoDaFalha(context, tarefa);
    if (!texto || !opcoes.arte) return;
    for (const chat of await service.chats(context, true)) {
      await opcoes.arte.telegram.oferecerPublicacao(chat, texto, tarefa.id, tarefa.revisao);
    }
  }

  async function avisarAprovadores(context: TenantContext, mandar: (chat: string) => Promise<void>) {
    const chats = await service.chats(context, true);
    const envios = await Promise.allSettled(chats.map(mandar));
    if (chats.length && envios.every(({ status }) => status === 'rejected')) throw new Error('Falha ao avisar os aprovadores');
  }

  async function processarAgenda(tarefa: TarefaAgenda, context: TenantContext) {
    if (tarefa.tipo === 'avisar_agenda') {
      const texto = await agendas.aviso(context, tarefa.semana);
      if (!texto) return;
      await avisarAprovadores(context, (chat) => opcoes.canal.enviar(chat, texto));
      await agendas.confirmarAviso(context, tarefa.semana);
      return;
    }
    const passou = await agendas.passou(context, tarefa.id);
    if (!passou) return;
    const { texto, ideia, versao } = passou;
    await avisarAprovadores(context, (chat) => versao && opcoes.arte
      ? opcoes.arte.telegram.oferecerPublicacao(chat, texto, ideia, versao) : opcoes.canal.enviar(chat, texto));
    await agendas.encerrar(context, tarefa.id);
  }

  async function processar(tarefa: TarefaFila, context: TenantContext) {
    if (tarefa.tipo === 'avisar_agenda' || tarefa.tipo === 'encerrar_post') return processarAgenda(tarefa, context);
    if (tarefa.tipo === 'publicar_arte') return processarPublicacao(tarefa, context);
    if (tarefa.tipo === 'gerar_carrossel') return processarCarrossel(tarefa, context);
    if (tarefa.tipo === 'gerar_propostas') return processarPropostas(tarefa, context);
    if (tarefa.tipo === 'enviar_resumo_semana') {
      const resumo = await service.resumo(context, tarefa);
      if (!resumo) return;
      const blocos = blocosResumo(tarefa.semana, resumo.posts);
      let falhou = false;
      for (const destino of resumo.destinos) {
        for (const [indice, texto] of blocos.entries()) {
          if (indice < destino.confirmados) continue;
          try {
            await opcoes.canal.enviar(destino.chat, texto);
          } catch {
            falhou = true;
            break;
          }
          if (!(await service.confirmarEnvio(context, tarefa, destino.id, indice + 1))) return;
        }
      }
      if (falhou) throw new Error('Falha ao enviar o resumo semanal');
      await service.finalizar(context, tarefa, false);
      return;
    }

    if (tarefa.tipo === 'transcrever') {
      const ideia = await service.preparar(context, tarefa);
      if (!ideia) return;
      if (!ideia.caminho) throw new UnrecoverableError('Áudio indisponível');
      const resposta = await opcoes.provedores.transcrever(context.tenantId, ideia.caminho);
      const texto = resposta.texto.trim().slice(0, 16_000);
      const gravada = await service.registrarTranscricao(context, tarefa, texto, resposta.consumo);
      if (!texto) throw new UnrecoverableError('Áudio sem transcrição');
      if (gravada) await agendar({ ...tarefa, tipo: 'classificar_ideia' });
      return;
    }

    for (;;) {
      const ideia = await service.preparar(context, tarefa);
      if (!ideia) return;
      if (ideia.falhas >= 2) throw new UnrecoverableError('Classificação inválida após duas tentativas');
      const texto = ideia.texto?.trim() ?? '';
      // Uma legenda escrita já representa a ideia e evita enviar a foto ao provedor.
      const imagem = !texto && ideia.tipo === 'imagem' && ideia.caminho
        ? { tenantId: context.tenantId, caminho: ideia.caminho } : undefined;
      if (!texto && !imagem) throw new UnrecoverableError('Ideia sem conteúdo para classificar');
      const resposta = await opcoes.provedores.classificar(ideia.config, texto, ideia.falhas > 0, imagem);
      const resultado = await service.registrarClassificacao(
        context, tarefa, resposta.dados, resposta.consumo, ideia.config, opcoes.gerarAutomaticamente, Boolean(opcoes.arte)
      );
      if (resultado !== 'inválida') return;
    }
  }

  const worker = new Worker(queueName, async (job, token) => {
    const parse = jobSchema.safeParse(job.data);
    if (!parse.success) throw new UnrecoverableError('Tarefa inválida');
    const dados = parse.data;
    if (opcoes.somenteArteDaIdeia !== undefined) {
      const tarefa = dados.tipo === 'notificar_falha' ? dados.tarefa : dados;
      if (tarefa.tipo !== 'gerar_carrossel' || tarefa.id !== opcoes.somenteArteDaIdeia) {
        throw new UnrecoverableError('Tarefa fora do ensaio local');
      }
    }
    const context = TenantContext.create(dados.tenant_id);
    if (dados.tipo === 'notificar_falha' && dados.tarefa.tenant_id !== dados.tenant_id) {
      throw new UnrecoverableError('Cliente divergente na tarefa de aviso');
    }
    const status = await executarComTrava(opcoes.pool, context.tenantId, async () => {
      if (!(await service.ativo(context))) return;
      if (dados.tipo === 'notificar_falha') {
        const tarefa = dados.tarefa;
        const alvo = 'semana' in tarefa ? tarefa.semana : 'ideia #' + tarefa.id;
        try {
          if (tarefa.tipo === 'publicar_arte') await avisarFalhaNaPublicacao(tarefa, context);
          else await enviar(tarefa, ['Falha no processamento de ' + alvo + ' (' + tarefa.tipo + ').'], true);
        } catch { throw new Error('Falha ao enviar aviso aos aprovadores'); }
        return;
      }
      try {
        await processar(dados, context);
      } catch (error) {
        const permanente = error instanceof UnrecoverableError || error instanceof LimiteIdeiasAtingido ||
          (error instanceof FalhaInstagram && error.permanente);
        const final = permanente || job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
        if (final && (dados.tipo === 'avisar_agenda' || dados.tipo === 'encerrar_post')) {
          // O que falhou foi o próprio aviso. O post cuja hora passou é encerrado assim mesmo.
          if (dados.tipo === 'encerrar_post' && await service.ativo(context)) await agendas.encerrar(context, dados.id);
        } else if (final && await service.ativo(context)) {
          // O aviso da publicação lê o motivo gravado, por isso o estado vem antes dele.
          if (dados.tipo === 'publicar_arte') {
            await publicacoes.falhar(context, dados, error instanceof FalhaInstagram ? error.motivo : 'instagram', agora());
          }
          await queue.add('notificar_falha', { tipo: 'notificar_falha', tenant_id: dados.tenant_id, tarefa: dados }, {
            jobId: 'aviso-' + jobId(dados), removeOnComplete: { age: 86_400 }
          });
          if (dados.tipo === 'gerar_carrossel') await carrosseis.finalizar(context, dados, true);
          else if (dados.tipo === 'gerar_propostas') await propostas.finalizar(context, dados, true);
          else if (dados.tipo !== 'publicar_arte' && dados.tipo !== 'avisar_agenda' && dados.tipo !== 'encerrar_post') await service.finalizar(context, dados, true);
        }
        if (error instanceof FalhaInstagram) reportar(error.message);
        const mensagem = 'Falha no processamento ' + dados.tipo;
        if (permanente) throw new UnrecoverableError(mensagem);
        throw new Error(mensagem);
      }
    });
    if (status.ocupado) {
      await job.moveToDelayed(Date.now() + atraso, token);
      throw new DelayedError();
    }
  }, { prefix: opcoes.prefixo, connection: conexaoRedis(opcoes.redis, true), concurrency: 3 });

  worker.on('error', () => reportar('Orquestrador indisponível'));
  worker.on('failed', (job) => {
    if (job) reportar('Tarefa do orquestrador falhou (tentativa ' + job.attemptsMade + ')');
  });

  return {
    queue, worker,
    async agendarPendentes() {
      for (const context of await service.clientesAtivos()) {
        const tarefas: TarefaFila[] = [];
        if (opcoes.somenteArteDaIdeia === undefined) {
          tarefas.push(...await service.pendentes(context));
          if (opcoes.provedores.gerarOpcoes) tarefas.push(...await propostas.pendentes(context));
        }
        if (opcoes.arte && opcoes.somenteArteDaIdeia === undefined) {
          // Um problema na agenda não pode parar as outras tarefas do cliente.
          try { tarefas.push(...await agendas.rodar(context)); } catch { reportar('Falha ao conferir a agenda'); }
        }
        if (opcoes.arte && opcoes.somenteArteDaIdeia === undefined) tarefas.push(...await publicacoes.pendentes(context));
        if (opcoes.arte) tarefas.push(...await carrosseis.pendentes(context, opcoes.somenteArteDaIdeia));
        if (tarefas.length) {
          await queue.addBulk(tarefas.map((tarefa) => ({
            name: tarefa.tipo, data: tarefa, opts: { jobId: jobId(tarefa) }
          })));
        }
      }
    },
    async respondendo() {
      // A leitura passa pelo Redis e falha se ele estiver fora.
      return !(await queue.isPaused()) && worker.isRunning();
    },
    async fechar() {
      try { await worker.close(); } finally { await queue.close(); }
    }
  };
}
