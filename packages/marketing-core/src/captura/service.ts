import type { AcaoCarrossel, CarrosselService, ResultadoDecisao } from '../editorial/carrossel.js';
import type { AgendaService } from '../editorial/agenda.js';
import type { PublicacaoService } from '../editorial/publicacao.js';
import type { PropostaService } from '../editorial/propostas.js';
import { IdeiaService } from '../editorial/ideias.js';
import type { SerieService } from '../editorial/serie.js';
import type { SemanaService, TemaDaSemana } from '../editorial/semana.js';
import { LimiteIdeiasAtingido } from '../editorial/uso.js';
import type { TenantContext } from '../tenant/context.js';
import {
  RecusaCaptura, VinculoCanalService, type CanalMensagem, type CliqueCanal, type ArquivoCanal, type MensagemRecebida,
  type VínculoCanal
} from './canal.js';

export type ArmazenarMidia = (context: TenantContext, chave: string, arquivo: ArquivoCanal) => Promise<string>;

const instrucao = 'Vincule este chat com /vincular CÓDIGO.';

function numeroPositivo(texto?: string): number | undefined {
  if (!texto || !/^[1-9]\d{0,9}$/.test(texto)) return undefined;
  const numero = Number(texto);
  return numero <= 2_147_483_647 ? numero : undefined;
}

function lerReferencia(texto: string | undefined) {
  const partes = texto?.split('-');
  const id = numeroPositivo(partes?.[0]);
  const revisao = numeroPositivo(partes?.[1]);
  return id && revisao && partes?.length === 2 ? { id, revisao } : undefined;
}

function mostrarTema(tema: TemaDaSemana) {
  return ['Semana ' + tema.numero + ' (' + tema.periodo + ') · ' + tema.nomePilar, 'Tema: ' + tema.tema,
    'Capa sugerida: ' + tema.gancho, 'Pílula de IA: ' + tema.pilula,
    ...(tema.conferir ? ['Confira antes de publicar: ' + tema.conferir] : []),
    'Para criar a ideia: /tema ' + tema.numero].join('\n');
}
function textoDoTema(tema: TemaDaSemana) {
  return ['Pilar: ' + tema.nomePilar, ...(tema.serieCarrossel ? ['Série: ' + tema.serieCarrossel] : []),
    'Tema: ' + tema.tema, 'Gancho sugerido para a capa: ' + tema.gancho].join('\n');
}

const acoesCarrossel = new Map<string, AcaoCarrossel>([
  ['aprovar', 'aprovar'], ['ajustar', 'ajustar'], ['descartar', 'descartar']
]);

export class CapturaService {
  constructor(
    private readonly vinculos: VinculoCanalService,
    private readonly ideias: IdeiaService,
    private readonly armazenar: ArmazenarMidia,
    private readonly propostas?: PropostaService,
    private readonly carrosseis?: CarrosselService,
    private readonly publicacoes?: PublicacaoService,
    private readonly semanas?: SemanaService,
    private readonly agenda?: AgendaService,
    private readonly series?: SerieService
  ) {}

  async receber(canal: CanalMensagem, mensagem: MensagemRecebida): Promise<void> {
    try {
      const resposta = await this.processar(canal, mensagem);
      if (resposta) await canal.enviar(mensagem.chat, resposta);
    } catch (error) {
      if (!(error instanceof RecusaCaptura) && !(error instanceof LimiteIdeiasAtingido)) throw error;
      await canal.enviar(mensagem.chat, error.message);
    }
  }

  async receberClique(canal: CanalMensagem, clique: CliqueCanal): Promise<void> {
    if (!canal.responderClique) return;
    const [grupo, operacao, identificador, versao, ...extras] = clique.dados.split(':');
    const acao = acoesCarrossel.get(operacao ?? '');
    const id = numeroPositivo(identificador);
    const revisao = numeroPositivo(versao);
    const publicar = operacao === 'publicar' && this.publicacoes;
    const agendar = operacao === 'agendar' && this.agenda;
    if (!this.carrosseis || grupo !== 'arte' || (!acao && !publicar && !agendar) || !id || !revisao || extras.length) {
      await canal.responderClique(clique.id, 'Ação indisponível.');
      return;
    }
    const vinculo = await this.vinculos.resolver(canal.nome, clique.chat);
    if (!vinculo) {
      await canal.responderClique(clique.id, 'Vincule este chat para decidir.');
      return;
    }
    const ref = { id, revisao };
    const resultado: ResultadoDecisao = publicar ? await publicar.solicitar(vinculo, ref)
      : agendar ? await agendar.agendar(vinculo, ref) : await this.carrosseis.decidir(vinculo, ref, acao!);
    await canal.responderClique(clique.id, resultado.mensagem).catch(() => undefined);
    if (resultado.retirar && canal.atualizarDecisao) {
      await canal.atualizarDecisao(clique.chat, clique.mensagemId, resultado.mensagem, clique.mensagemTexto).catch(() => undefined);
    }
    // Sem Instagram ligado, a aprovação termina aqui. Se a oferta se perder, /publicar ID a mostra de novo.
    if (resultado.aprovada && !resultado.agendada) await this.oferecerPublicacao(canal, vinculo, clique.chat, id).catch(() => undefined);
    if (resultado.pedirAjuste) {
      const numero = id + '-' + revisao;
      const pedido = 'Ajuste da arte ' + numero + '\nResponda a esta mensagem com a mudança desejada.';
      try {
        if (!canal.pedirResposta) throw new Error('Resposta forçada indisponível');
        await canal.pedirResposta(clique.chat, pedido);
      } catch {
        await canal.enviar(clique.chat, 'Envie /ajuste ' + numero + ' seguido da alteração desejada.');
      }
    }
  }

  private async oferecerPublicacao(canal: CanalMensagem, vinculo: VínculoCanal, chat: string, id: number) {
    if (!this.publicacoes || !canal.oferecerPublicacao) return 'Publicação indisponível.';
    const { mensagem, versao } = await this.publicacoes.oferecer(vinculo, id);
    if (versao === undefined) return mensagem;
    await canal.oferecerPublicacao(chat, mensagem, id, versao, await this.agenda?.diaLivre(vinculo.context, id));
    return undefined;
  }

  private async processar(canal: CanalMensagem, mensagem: MensagemRecebida): Promise<string | undefined> {
    const texto = mensagem.texto?.trim() ?? '';
    const [comando, ...argumentos] = texto.startsWith('/') ? texto.split(/\s+/) : [];
    const vinculo = await this.vinculos.resolver(canal.nome, mensagem.chat);
    if (comando === '/vincular') {
      const codigo = argumentos[0];
      if (vinculo) return 'Este chat já está vinculado.';
      if (!codigo || argumentos.length !== 1) return instrucao;
      return await this.vinculos.vincular(canal.nome, mensagem.chat, codigo)
        ? 'Chat vinculado. Pode mandar suas ideias.'
        : 'Código inválido, expirado ou já utilizado.';
    }
    if (!vinculo) return instrucao;

    if (this.carrosseis && canal.nome === 'telegram') {
      if (comando === '/arte' || comando === '/gerar') {
        const id = numeroPositivo(argumentos[0]);
        if (!id || (comando === '/gerar' && argumentos.length !== 1)) return 'Use ' + comando + ' ID.';
        const pergunta = argumentos.length > 1 ? argumentos.slice(1).join(' ') : undefined;
        return this.carrosseis.solicitar(vinculo, id, comando === '/arte', pergunta);
      }
      if (comando === '/ajuste') {
        const ref = lerReferencia(argumentos[0]);
        if (!ref || argumentos.length < 2) return 'Use /ajuste ID-VERSÃO seguido do pedido.';
        const pedido = texto.replace(/^\/ajuste\s+\S+\s+/u, '');
        return this.carrosseis.ajustar(vinculo, ref, pedido);
      }
      if (comando === '/publicar' && this.publicacoes) {
        const id = numeroPositivo(argumentos[0]);
        if (!id || argumentos.length !== 1) return 'Use /publicar ID.';
        return this.oferecerPublicacao(canal, vinculo, mensagem.chat, id);
      }
      if (!comando && mensagem.respostaAoBot) {
        const match = mensagem.respostaAoBot.match(/^Ajuste da arte ([0-9]+-[0-9]+)\n/u);
        const ref = lerReferencia(match?.[1]);
        if (ref) return this.carrosseis.ajustar(vinculo, ref, texto);
      }
    }

    if (comando === '/ideias') {
      const recentes = await this.ideias.ultimasDoCanal(vinculo, canal.nome);
      return recentes.length ? recentes.map((ideia) => {
        const descricao = (ideia.resumo || ideia.texto || '(mídia)').replace(/\s+/g, ' ').slice(0, 140);
        return '#' + ideia.id + ' [' + ideia.status + '] ' + descricao;
      }).join('\n') : 'Nenhuma ideia registrada.';
    }
    if (comando === '/descartar') {
      const id = argumentos[0] ?? '';
      const numero = Number(id);
      if (argumentos.length !== 1 || !/^[1-9]\d*$/.test(id) || numero > 2_147_483_647) {
        return 'Use /descartar ID.';
      }
      return await this.ideias.descartarDoCanal(vinculo, canal.nome, numero)
        ? 'Ideia #' + numero + ' descartada.' : 'Ideia não encontrada.';
    }
    if (this.propostas && canal.nome === 'telegram') {
      if (comando === '/gerar') {
        const id = numeroPositivo(argumentos[0]);
        if (!id || argumentos.length !== 1) return 'Use /gerar ID.';
        return this.propostas.solicitar(vinculo, id);
      }
      if (comando === '/aprovar') {
        const partes = argumentos[0]?.split('-');
        const id = numeroPositivo(partes?.[0]);
        const revisao = numeroPositivo(partes?.[1]);
        const escolha = argumentos[1]?.toUpperCase();
        if (!id || !revisao || partes?.length !== 2 || argumentos.length !== 2 || (escolha !== 'A' && escolha !== 'B')) {
          return 'Use o comando /aprovar que aparece na mensagem das propostas.';
        }
        return this.propostas.aprovar(vinculo, id, revisao, escolha);
      }
    }
    if (comando === '/agenda' && this.agenda) return this.agenda.mostrar(vinculo.context);
    if (comando === '/tirar' && this.agenda) {
      const id = numeroPositivo(argumentos[0]);
      if (!id || argumentos.length !== 1) return 'Use /tirar ID. Veja o número em /agenda.';
      return this.agenda.tirar(vinculo, id);
    }
    if (comando === '/serie' && this.series) {
      if (!argumentos.length) return this.series.mostrar(vinculo.context);
      return argumentos.length === 1 && argumentos[0] === 'continuar' ? this.series.continuar(vinculo) : 'Use /serie ou /serie continuar.';
    }
    if (comando === '/semana' && this.semanas) {
      const temas = await this.semanas.temasAtuais(vinculo.context);
      return temas.length ? temas.map(mostrarTema).join('\n\n') : 'Não há tema no calendário para esta semana nem para a próxima.';
    }
    if (comando === '/tema' && this.semanas) {
      const numero = numeroPositivo(argumentos[0]);
      if (!numero || argumentos.length !== 1) return 'Use /tema NÚMERO. Veja o número em /semana.';
      const tema = await this.semanas.tema(vinculo.context, numero);
      if (!tema) return 'Não há tema no calendário para a semana ' + numero + '.';
      const id = await this.ideias.capturar(vinculo, canal.nome, {
        chave: mensagem.chat + ':' + mensagem.id, tipo: 'texto', texto: textoDoTema(tema), urgente: false
      });
      return ['anotado #' + id + ' · ' + tema.tema,
        ...(tema.serieCarrossel ? ['Quando ela aparecer como classificada em /ideias, use /gerar ' + id + '.']
          : ['Este assunto ainda não tem série de carrossel. A ideia fica guardada, sem arte.']),
        ...(tema.conferir ? ['Confira antes de publicar: ' + tema.conferir] : [])].join('\n');
    }
    if (comando && comando !== '/urgente') {
      const daSemana = (this.agenda ? '/agenda, /tirar ID, ' : '') + (this.series ? '/serie, ' : '') + (this.semanas ? '/semana, /tema NÚMERO, ' : '');
      if (this.carrosseis) return 'Comandos: ' + daSemana + '/ideias, /gerar ID, /arte ID, /ajuste, /publicar ID, /urgente e /descartar ID.';
      if (this.propostas && canal.nome === 'telegram') {
        return 'Comandos disponíveis: ' + daSemana + '/ideias, /urgente TEXTO, /descartar ID, /gerar ID e /aprovar.';
      }
      return 'Comandos disponíveis: ' + daSemana + '/ideias, /urgente TEXTO e /descartar ID.';
    }

    const urgente = comando === '/urgente';
    const conteudo = urgente ? texto.slice(comando.length).trim() : texto;
    if (urgente && !conteudo) return 'Use /urgente TEXTO.';
    const anexo = mensagem.anexo;
    if (!anexo && !conteudo) return undefined;
    const chave = mensagem.chat + ':' + mensagem.id;
    const guardar = anexo ? async () => {
      const arquivo = await canal.baixar(anexo);
      return this.armazenar(vinculo.context, canal.nome + ':' + chave, arquivo);
    } : undefined;
    const id = await this.ideias.capturar(vinculo, canal.nome, {
      chave, tipo: anexo?.tipo ?? 'texto', texto: anexo ? (mensagem.legenda?.trim() || null) : conteudo,
      urgente
    }, guardar);
    return 'anotado #' + id;
  }
}
