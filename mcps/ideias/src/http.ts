import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { MarketingPool, TenantContext } from '@setes/marketing-core';
import { criarMcp } from './server.js';

const maxBody = 128 * 1024;
class CorpoGrande extends Error {}

async function lerCorpo(req: IncomingMessage): Promise<unknown> {
  const blocos: Buffer[] = [];
  let total = 0;
  for await (const bloco of req.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(bloco) ? bloco : Buffer.from(bloco);
    total += bytes.length;
    if (total > maxBody) throw new CorpoGrande();
    blocos.push(bytes);
  }
  return JSON.parse(Buffer.concat(blocos, total).toString('utf8')) as unknown;
}

function recusar(res: ServerResponse, status: number, code: number, message: string): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id: null }));
}

export function criarHttpMcp(pool: MarketingPool, resolverToken: (token: string) => Promise<TenantContext | undefined>) {
  return createServer({ requestTimeout: 15_000, headersTimeout: 10_000, maxHeaderSize: 8192 }, (req, res) => {
    const responder = async () => {
      if (req.url !== '/mcp') return recusar(res, 404, -32601, 'Endpoint não encontrado');
      const porta = req.socket.localPort;
      const hosts = ['127.0.0.1:' + porta, 'localhost:' + porta];
      const host = req.headers.host?.toLowerCase();
      const origin = req.headers.origin;
      // Clientes locais podem omitir Origin. Origens de navegador devem ser locais e corresponder ao Host.
      if (!host || !hosts.includes(host) || (origin !== undefined && origin !== 'http://' + host)) {
        return recusar(res, 403, -32600, 'Origem ou host inválido');
      }

      const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
      const context = token ? await resolverToken(token) : undefined;
      if (!context) {
        res.setHeader('WWW-Authenticate', 'Bearer');
        return recusar(res, 401, -32600, 'Token MCP inválido ou inativo');
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return recusar(res, 405, -32600, 'Use POST no transporte HTTP sem sessão');
      }
      if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
        return recusar(res, 415, -32600, 'Use application/json');
      }

      let body: unknown;
      try {
        body = await lerCorpo(req);
      } catch (error) {
        if (error instanceof CorpoGrande) {
          res.setHeader('Connection', 'close');
          return recusar(res, 413, -32600, 'Corpo da requisição excede 128 KB');
        }
        return recusar(res, 400, -32700, 'JSON inválido');
      }

      const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
      const server = criarMcp(pool, async () => context);
      res.once('close', () => { void server.close().catch(() => undefined); });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    };
    void responder().catch(() => {
      if (!res.headersSent && !res.destroyed) recusar(res, 500, -32603, 'Falha no servidor MCP');
      else if (!res.writableEnded) res.destroy();
    });
  });
}
