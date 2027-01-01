import { z } from 'zod';
import { RecusaCaptura, type ArquivoCanal, type CanalMensagem, type MensagemRecebida, type CliqueCanal } from '@setes/marketing-core';

const identificador = z.number().int().safe();
const arquivo = z.object({ file_id: z.string().min(1).max(512), file_size: z.number().int().nonnegative().optional() });
const foto = arquivo.extend({ width: z.number().int().positive(), height: z.number().int().positive() });
const chatPrivado = z.object({ id: identificador.positive(), type: z.literal('private') });
const mensagem = z.object({
  message_id: identificador.positive(),
  chat: chatPrivado,
  reply_to_message: z.object({ from: z.object({ is_bot: z.boolean() }).optional(), text: z.string().optional() }).optional(),
  text: z.string().max(8192).optional(),
  caption: z.string().max(8192).optional(),
  voice: arquivo.optional(),
  audio: arquivo.optional(),
  photo: z.array(foto).max(32).optional()
});
const update = z.object({ update_id: identificador.nonnegative(), message: z.unknown().optional() });

const callback = z.object({
  id: z.string().min(1).max(128),
  data: z.string().min(1).max(64),
  from: z.object({ id: identificador.positive() }),
  message: z.object({ message_id: identificador.positive(), chat: chatPrivado, text: z.string().max(4096).optional() })
});

export function lerCliqueTelegram(input: unknown): CliqueCanal | undefined {
  const envelope = update.extend({ callback_query: callback }).safeParse(input);
  if (!envelope.success) return undefined;
  const clique = envelope.data.callback_query;
  if (clique.from.id !== clique.message.chat.id) return undefined;
  return { id: clique.id, chat: String(clique.message.chat.id), mensagemId: String(clique.message.message_id), mensagemTexto: clique.message.text, dados: clique.data };
}

export function lerTelegram(input: unknown): MensagemRecebida | undefined {
  const envelope = update.safeParse(input);
  if (!envelope.success) return undefined;
  const parsed = mensagem.safeParse(envelope.data.message);
  if (!parsed.success) return undefined;
  const msg = parsed.data;
  const audio = msg.voice ?? msg.audio;
  const imagem = msg.photo?.reduce<z.infer<typeof foto> | undefined>((maior, item) =>
    !maior || item.width * item.height > maior.width * maior.height ? item : maior, undefined);
  const anexo = audio
    ? { id: audio.file_id, tipo: 'audio' as const, tamanho: audio.file_size }
    : imagem && { id: imagem.file_id, tipo: 'imagem' as const, tamanho: imagem.file_size };
  return {
    chat: String(msg.chat.id), id: String(msg.message_id), texto: msg.text, legenda: msg.caption, anexo,
    respostaAoBot: msg.reply_to_message?.from?.is_bot ? msg.reply_to_message.text : undefined
  };
}

const limite = 20 * 1024 * 1024;
const resultado = z.object({ ok: z.literal(true), result: z.unknown() });
const arquivoRemoto = z.object({
  file_path: z.string().min(1).max(512), file_size: z.number().int().nonnegative().optional()
});
const api = 'https://api.telegram.org';

export class Telegram implements CanalMensagem {
  readonly nome = 'telegram';

  constructor(private readonly token: string, private readonly requisitar: typeof fetch = fetch) {}

  async enviar(chat: string, texto: string): Promise<void> {
    await this.chamar('sendMessage', { chat_id: chat, text: texto });
  }

  async enviarAlbum(chat: string, imagens: readonly Uint8Array[]): Promise<void> {
    const form = new FormData();
    form.append('chat_id', chat);
    form.append('media', JSON.stringify(imagens.map((_, n) => ({ type: 'photo', media: 'attach://slide' + n }))));
    imagens.forEach((bytes, n) => {
      form.append('slide' + n, new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'slide-' + (n + 1) + '.png');
    });
    await this.chamar('sendMediaGroup', form, 40_000);
  }

  async enviarDecisoes(chat: string, texto: string, id: number, versao: number): Promise<void> {
    const botoes = [
      { text: 'Aprovar', callback_data: 'arte:aprovar:' + id + ':' + versao },
      { text: 'Ajustar', callback_data: 'arte:ajustar:' + id + ':' + versao },
      { text: 'Descartar', callback_data: 'arte:descartar:' + id + ':' + versao }
    ];
    await this.chamar('sendMessage', { chat_id: chat, text: texto, reply_markup: { inline_keyboard: [botoes] } });
  }

  async oferecerPublicacao(chat: string, texto: string, id: number, versao: number, diaLivre?: string): Promise<void> {
    await this.chamar('sendMessage', { chat_id: chat, text: texto, reply_markup: { inline_keyboard: [
      [{ text: 'Publicar agora', callback_data: 'arte:publicar:' + id + ':' + versao }],
      ...(diaLivre ? [[{ text: 'Agendar: ' + diaLivre, callback_data: 'arte:agendar:' + id + ':' + versao }]] : [])
    ] } });
  }

  async responderClique(id: string, texto: string): Promise<void> {
    await this.chamar('answerCallbackQuery', { callback_query_id: id, text: texto });
  }

  async atualizarDecisao(chat: string, mensagemId: string, texto: string, anterior?: string): Promise<void> {
    await this.chamar('editMessageText', {
      chat_id: chat, message_id: Number(mensagemId), text: anterior ? anterior + '\n\n' + texto : texto,
      reply_markup: { inline_keyboard: [] }
    });
  }

  async pedirResposta(chat: string, texto: string): Promise<void> {
    await this.chamar('sendMessage', { chat_id: chat, text: texto, reply_markup: { force_reply: true } });
  }

  async baixar(anexo: NonNullable<MensagemRecebida['anexo']>): Promise<ArquivoCanal> {
    const muitoGrande = () => new RecusaCaptura('O arquivo excede o limite de 20 MB.');
    if (anexo.tamanho !== undefined && anexo.tamanho > limite) throw muitoGrande();
    const dados = arquivoRemoto.safeParse(await this.chamar('getFile', { file_id: anexo.id }));
    if (!dados.success) throw new Error('Resposta inválida do Telegram para getFile');
    if ((dados.data.file_size ?? 0) > limite) throw muitoGrande();
    const partes = dados.data.file_path.split('/');
    if (partes.some((parte) =>
      !parte || parte === '.' || parte === '..' || parte.includes('\\') ||
      [...parte].some((caractere) => caractere.charCodeAt(0) < 32)
    )) {
      throw new Error('Caminho de arquivo inválido do Telegram');
    }
    const caminho = partes.map(encodeURIComponent).join('/');
    const extensao = partes.at(-1)?.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase() ?? 'bin';
    const resposta = await this.fetchTelegram(api + '/file/bot' + this.token + '/' + caminho);
    if (!resposta.body) throw new Error('Download do Telegram retornou sem arquivo');
    const leitura = resposta.body.getReader();
    const blocos: Uint8Array[] = [];
    let tamanho = 0;
    try {
      if (Number(resposta.headers.get('content-length')) > limite) throw muitoGrande();
      for (;;) {
        const bloco = await leitura.read();
        if (bloco.done) break;
        tamanho += bloco.value.byteLength;
        if (tamanho > limite) throw muitoGrande();
        blocos.push(bloco.value);
      }
      if (tamanho === 0) throw new Error('Arquivo vazio');
    } catch (error) {
      await leitura.cancel().catch(() => undefined);
      if (error instanceof RecusaCaptura) throw error;
      throw new Error('Download do Telegram incompleto');
    } finally {
      leitura.releaseLock();
    }
    return { bytes: Buffer.concat(blocos, tamanho), extensao };
  }

  private async chamar(metodo: string, body: FormData | Record<string, unknown>, timeout = 10_000) {
    const init: RequestInit = body instanceof FormData ? { method: 'POST', body }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    const resposta = await this.fetchTelegram(api + '/bot' + this.token + '/' + metodo, init, timeout);
    const json: unknown = await resposta.json().catch(() => undefined);
    const dados = resultado.safeParse(json);
    if (!dados.success) throw new Error('O Telegram não aceitou ' + metodo);
    return dados.data.result;
  }

  private async fetchTelegram(url: string, init?: RequestInit, timeout = 10_000): Promise<Response> {
    // Os erros do transporte podem incluir a URL, que contém o token.
    const resposta = await this.requisitar(url, {
      ...init, redirect: 'error', signal: AbortSignal.timeout(timeout)
    }).catch(() => { throw new Error('Falha de conexão com o Telegram'); });
    if (!resposta.ok) {
      await resposta.body?.cancel().catch(() => undefined);
      throw new Error('Telegram respondeu com HTTP ' + resposta.status);
    }
    return resposta;
  }
}
