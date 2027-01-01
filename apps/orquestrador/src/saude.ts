import { createServer } from 'node:http';
import type { Saude } from '@setes/marketing-core';

/** Atende só nesta máquina: quem publica o resultado é o /health da captura. */
export function abrirSaude(porta: number, saude: () => Promise<Saude>, tentarDeNovoMs = 3000) {
  let timer: NodeJS.Timeout | undefined;
  let avisou = false;
  const server = createServer({ requestTimeout: 5000, headersTimeout: 5000 }, (req, res) => {
    if (req.method !== 'GET' || req.url !== '/health') { res.writeHead(404).end(); return; }
    void saude().then((resultado) => {
      res.writeHead(resultado.ok ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(resultado));
    });
  });
  const escutar = () => { server.listen(porta, '127.0.0.1'); };
  // Uma porta ocupada não pode derrubar o processamento das ideias.
  server.on('error', () => {
    if (!avisou) console.error('Porta do /health do orquestrador indisponível. Tentando de novo.');
    avisou = true;
    timer = setTimeout(escutar, tentarDeNovoMs);
  });
  escutar();
  return {
    server,
    fechar() {
      clearTimeout(timer);
      server.close();
      server.closeAllConnections();
    }
  };
}
