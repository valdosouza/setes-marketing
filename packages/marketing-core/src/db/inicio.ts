import type { MarketingPool } from './pool.js';

/** Última migração de que os serviços dependem. */
export const VERSAO_BANCO = 11;

export class MigracaoPendente extends Error {
  constructor() { super('Migração pendente. Rode pnpm migrate up até a ' + String(VERSAO_BANCO).padStart(4, '0')); }
}

// Só o que pode se resolver sozinho. Senha, permissão, banco ou tabela inexistente continuam sendo falha imediata.
const passageiros = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN', 'ENOTFOUND',
  'PROTOCOL_CONNECTION_LOST', 'ER_CON_COUNT_ERROR', 'ER_SERVER_SHUTDOWN'
]);

function codigoDoErro(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
}

/** Confere a migração exigida. Com `aguardar`, tenta de novo enquanto o MySQL estiver indisponível. */
export async function conferirBanco(
  pool: Pick<MarketingPool, 'execute'>, opcoes: { aguardar: boolean; intervaloMs?: number }
): Promise<void> {
  for (let tentativa = 1; ; tentativa += 1) {
    try {
      const [linhas] = await pool.execute('SELECT version FROM tb_schema_migration WHERE version = ?', [VERSAO_BANCO]);
      if (!Array.isArray(linhas) || linhas.length !== 1) throw new MigracaoPendente();
      if (tentativa > 1) console.error('MySQL disponível. Continuando o início.');
      return;
    } catch (error) {
      const codigo = codigoDoErro(error);
      if (!opcoes.aguardar || !passageiros.has(codigo)) throw error;
      if (tentativa % 20 === 1) console.error('MySQL indisponível (' + codigo + '). Aguardando para iniciar.');
    }
    await new Promise((ok) => { setTimeout(ok, opcoes.intervaloMs ?? 3000); });
  }
}

/** Marca a falha e encerra o processo mesmo que algo o mantenha vivo, como a instrumentação do PM2. */
export function encerrarComFalha(): void {
  process.exitCode = 1;
  setTimeout(() => { process.exit(1); }, 1000).unref();
}
