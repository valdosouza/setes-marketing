import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { expect, it, vi } from 'vitest';
import { criarServidor } from '../../../apps/captura/src/http.js';
import { abrirSaude } from '../../../apps/orquestrador/src/saude.js';
import { criarSaude } from '../src/saude.js';

const opcoes = { limiteMs: 50, validadeMs: 60_000 };

it('resume as conferências sem expor o erro', async () => {
  const saude = criarSaude({
    banco: async () => true, fila: async () => { throw new Error('senha-secreta'); }, lenta: () => new Promise(() => undefined)
  }, opcoes);
  expect(await saude()).toEqual({ ok: false, banco: true, fila: false, lenta: false });
});

it('reaproveita o resultado e confere de novo depois da validade', async () => {
  const banco = vi.fn(async () => true);
  const guardada = criarSaude({ banco }, opcoes);
  await Promise.all([guardada(), guardada()]);
  await guardada();
  expect(banco).toHaveBeenCalledTimes(1);
  const vencida = criarSaude({ banco }, { ...opcoes, validadeMs: 0 });
  await vencida();
  await vencida();
  expect(banco).toHaveBeenCalledTimes(3);
});

it('publica a saúde no endereço da captura e mantém o resto fechado', async () => {
  let ok = true;
  const server = criarServidor({} as never, {} as never, 'segredo', async () => ({ ok, banco: ok }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  try {
    const bem = await fetch(base + '/health');
    expect([bem.status, await bem.json()]).toEqual([200, { ok: true, banco: true }]);
    expect((await fetch(base + '/health', { method: 'HEAD' })).status).toBe(200);
    ok = false;
    expect((await fetch(base + '/health')).status).toBe(503);
    expect((await fetch(base + '/health', { method: 'POST' })).status).toBe(404);
    expect((await fetch(base + '/')).status).toBe(404);
    expect((await fetch(base + '/telegram/webhook', { method: 'POST' })).status).toBe(403);
  } finally {
    server.close();
  }
});

it('espera a porta do orquestrador ficar livre sem derrubar o processo', async () => {
  const aviso = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const ocupante = createServer().listen(0, '127.0.0.1');
  await once(ocupante, 'listening');
  const { port } = ocupante.address() as AddressInfo;
  const saude = abrirSaude(port, async () => ({ ok: true }), 20);
  try {
    await vi.waitFor(() => expect(aviso).toHaveBeenCalledTimes(1));
    ocupante.close();
    await vi.waitFor(async () => expect((await fetch('http://127.0.0.1:' + port + '/health')).status).toBe(200));
    expect(aviso).toHaveBeenCalledTimes(1);
  } finally {
    saude.fechar();
    aviso.mockRestore();
  }
});
