import type { PropostaService } from '../editorial/propostas.js';
import { IdeiaService } from '../editorial/ideias.js';
import { LimiteIdeiasAtingido } from '../editorial/uso.js';
import type { TenantContext } from '../tenant/context.js';
import {
  RecusaCaptura, VinculoCanalService, type CanalMensagem, type ArquivoCanal, type MensagemRecebida
} from './canal.js';

export type ArmazenarMidia = (context: TenantContext, chave: string, arquivo: ArquivoCanal) => Promise<string>;

const instrucao = 'Vincule este chat com /vincular CÓDIGO.';

function numeroPositivo(texto?: string): number | undefined {
  if (!texto || !/^[1-9]\d{0,9}$/.test(texto)) return undefined;
  const numero = Number(texto);
  return numero <= 2_147_483_647 ? numero : undefined;
}

export class CapturaService {
  constructor(
    private readonly vinculos: VinculoCanalService,
    private readonly ideias: IdeiaService,
    private readonly armazenar: ArmazenarMidia,
    private readonly propostas?: PropostaService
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
    if (comando && comando !== '/urgente') {
      if (this.propostas && canal.nome === 'telegram') {
        return 'Comandos disponíveis: /ideias, /urgente TEXTO, /descartar ID, /gerar ID e /aprovar.';
      }
      return 'Comandos disponíveis: /ideias, /urgente TEXTO e /descartar ID.';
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
