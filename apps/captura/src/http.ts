import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { CanalMensagem, CapturaService, Saude } from '@setes/marketing-core';
import { lerCliqueTelegram, lerTelegram } from './telegram.js';

const maxBody = 256 * 1024;
class CorpoGrande extends Error {}

async function lerJson(req: IncomingMessage): Promise<unknown> {
  const blocos: Buffer[] = [];
  let tamanho = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    const bloco = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    tamanho += bloco.length;
    if (tamanho > maxBody) throw new CorpoGrande();
    blocos.push(bloco);
  }
  return JSON.parse(Buffer.concat(blocos).toString('utf8')) as unknown;
}

function fechar(res: ServerResponse, status: number): void {
  res.writeHead(status).end();
}

export function criarServidor(captura: CapturaService, canal: CanalMensagem, segredo: string, saude?: () => Promise<Saude>,
  imagemPublica?: (nome: string) => Promise<Buffer | undefined>) {
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(segredo)) throw new Error('TELEGRAM_WEBHOOK_SECRET inválido');
  const esperado = Buffer.from(segredo);
  const server = createServer({ requestTimeout: 30_000, headersTimeout: 15_000 }, (req, res) => {
    const atender = async () => {
      if (saude && req.url === '/health' && (req.method === 'GET' || req.method === 'HEAD')) {
        const resultado = await saude();
        res.writeHead(resultado.ok ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(resultado));
        return;
      }
      if (imagemPublica && req.url?.startsWith('/publico/') && (req.method === 'GET' || req.method === 'HEAD')) {
        const imagem = await imagemPublica(req.url.slice('/publico/'.length));
        if (!imagem) return fechar(res, 404);
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': imagem.length, 'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' });
        res.end(req.method === 'HEAD' ? undefined : imagem);
        return;
      }
      if (req.method !== 'POST' || req.url !== '/telegram/webhook') return fechar(res, 404);
      const recebido = req.headers['x-telegram-bot-api-secret-token'];
      const token = typeof recebido === 'string' && recebido.length <= 256 ? Buffer.from(recebido) : Buffer.alloc(0);
      if (token.length !== esperado.length || !timingSafeEqual(token, esperado)) return fechar(res, 403);

      let dados: unknown;
      try {
        dados = await lerJson(req);
      } catch (error) {
        if (error instanceof CorpoGrande) {
          res.setHeader('Connection', 'close');
          return fechar(res, 413);
        }
        return fechar(res, 400);
      }
      const clique = lerCliqueTelegram(dados);
      if (clique) await captura.receberClique(canal, clique);
      else {
        const mensagem = lerTelegram(dados);
        if (mensagem) await captura.receber(canal, mensagem);
      }
      fechar(res, 200);
    };
    void atender().catch(() => {
      // Não registrar update, texto, URL, token ou erros do driver.
      console.error('Falha ao processar webhook do Telegram');
      fechar(res, 503);
    });
  });
  return server;
}
