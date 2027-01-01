import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { connect, createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { expect, vi } from 'vitest';

const raiz = fileURLToPath(new URL('../../..', import.meta.url));

async function portaLivre(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

function iniciar(script: string, args: string[], env: Record<string, string>) {
  // O temporizador imita a instrumentação do PM2, que mantém vivo o processo que só define exitCode.
  const filho = spawn(process.execPath, ['--import', 'data:text/javascript,setInterval(()=>{},1000)', script, ...args], {
    cwd: raiz, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe']
  });
  let saida = '';
  filho.stdout.on('data', (parte) => { saida += String(parte); });
  filho.stderr.on('data', (parte) => { saida += String(parte); });
  return { filho, saida: () => saida };
}

/** Sobe os três serviços compilados com o MySQL fora do ar e só depois abre o caminho até o banco de teste. */
export async function verificarInicio(mysql: string, redis: string): Promise<void> {
  const url = new URL(mysql);
  const [db, captura, mcp, orquestrador] = [await portaLivre(), await portaLivre(), await portaLivre(), await portaLivre()];
  const env = {
    NODE_ENV: 'test', DB_HOST: '127.0.0.1', DB_PORT: String(db), DB_DATABASE: url.pathname.slice(1),
    DB_USER: decodeURIComponent(url.username), DB_PASSWORD: decodeURIComponent(url.password),
    TELEGRAM_BOT_TOKEN: '1:teste', TELEGRAM_WEBHOOK_SECRET: 'teste', CAPTURA_HOST: '127.0.0.1', CAPTURA_PORT: String(captura),
    ORQUESTRADOR_PORT: String(orquestrador),
    MCP_HTTP_PORT: String(mcp), MARKETING_MEDIA_ROOT: tmpdir(), REDIS_URL: redis, OPENAI_API_KEY: 'teste',
    OPENAI_MODEL: 'gpt-5.4-mini', IA_PROVEDOR: 'openai', IA_PROVEDOR_GERACAO: 'openai', WHISPER_USD_MINUTO: '0.006',
    PROPOSTAS_COM_ARTE: 'false', GERAR_PROPOSTAS_AUTOMATICAMENTE: 'false'
  };
  const servicos = [
    { ...iniciar('apps/captura/dist/main.js', [], env), pronto: 'escutando em' },
    { ...iniciar('apps/orquestrador/dist/main.js', [], env), pronto: 'Orquestrador iniciado' },
    { ...iniciar('mcps/ideias/dist/main.js', ['--http'], env), pronto: 'escutando em' }
  ];
  const stdio = iniciar('mcps/ideias/dist/main.js', ['--stdio'], env);
  const ponte = createServer((cliente) => {
    const destino = connect(Number(url.port || 3306), url.hostname);
    cliente.pipe(destino).pipe(cliente);
    cliente.on('error', () => destino.destroy());
    destino.on('error', () => cliente.destroy());
  });
  try {
    await vi.waitFor(() => {
      for (const s of servicos) expect(s.saida()).toContain('MySQL indisponível (ECONNREFUSED)');
      expect(stdio.filho.exitCode).toBe(1);
    }, { timeout: 15_000, interval: 100 });
    for (const s of servicos) {
      expect(s.filho.exitCode).toBeNull();
      expect(s.saida()).not.toContain(s.pronto);
    }

    ponte.listen(db, '127.0.0.1');
    await vi.waitFor(() => {
      for (const s of servicos) expect(s.saida()).toContain(s.pronto);
    }, { timeout: 15_000, interval: 100 });
    expect((await fetch('http://127.0.0.1:' + captura + '/')).status).toBe(404);
    const saude = async () => {
      const resposta = await fetch('http://127.0.0.1:' + captura + '/health');
      return [resposta.status, await resposta.json()];
    };
    await vi.waitFor(async () => expect(await saude()).toEqual([200, { ok: true, banco: true, orquestrador: true }]),
      { timeout: 15_000, interval: 500 });
    const worker = servicos[1]!.filho;
    worker.kill();
    await once(worker, 'exit');
    await vi.waitFor(async () => expect(await saude()).toEqual([503, { ok: false, banco: true, orquestrador: false }]),
      { timeout: 15_000, interval: 500 });
  } finally {
    for (const { filho } of [...servicos, stdio]) {
      if (filho.exitCode === null && filho.signalCode === null) { filho.kill(); await once(filho, 'exit'); }
    }
    if (ponte.listening) ponte.close();
  }
}
