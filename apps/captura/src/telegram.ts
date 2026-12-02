import { z } from 'zod';
import { RecusaCaptura, type ArquivoCanal, type CanalMensagem, type MensagemRecebida } from '@setes/marketing-core';

const identificador = z.number().int().safe();
const arquivo = z.object({ file_id: z.string().min(1).max(512), file_size: z.number().int().nonnegative().optional() });
const foto = arquivo.extend({ width: z.number().int().positive(), height: z.number().int().positive() });
const mensagem = z.object({
  message_id: identificador.positive(),
  chat: z.object({ id: identificador.positive(), type: z.literal('private') }),
  text: z.string().max(8192).optional(),
  caption: z.string().max(8192).optional(),
  voice: arquivo.optional(),
  audio: arquivo.optional(),
  photo: z.array(foto).max(32).optional()
});
const update = z.object({ update_id: identificador.nonnegative(), message: z.unknown().optional() });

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
  return { chat: String(msg.chat.id), id: String(msg.message_id), texto: msg.text, legenda: msg.caption, anexo };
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

  private async chamar(metodo: 'getFile' | 'sendMessage', body: Record<string, string>) {
    const resposta = await this.fetchTelegram(api + '/bot' + this.token + '/' + metodo, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const json: unknown = await resposta.json().catch(() => undefined);
    const dados = resultado.safeParse(json);
    if (!dados.success) throw new Error('O Telegram não aceitou ' + metodo);
    return dados.data.result;
  }

  private async fetchTelegram(url: string, init?: RequestInit): Promise<Response> {
    // Os erros do transporte podem incluir a URL, que contém o token.
    const resposta = await this.requisitar(url, {
      ...init, redirect: 'error', signal: AbortSignal.timeout(10_000)
    }).catch(() => { throw new Error('Falha de conexão com o Telegram'); });
    if (!resposta.ok) {
      await resposta.body?.cancel().catch(() => undefined);
      throw new Error('Telegram respondeu com HTTP ' + resposta.status);
    }
    return resposta;
  }
}
