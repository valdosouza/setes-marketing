import { fileURLToPath } from 'node:url';
import { config as dotEnv } from 'dotenv';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  conferirBanco, createMarketingPool, encerrarComFalha, MigracaoPendente, parseMarketingEnv, TenantAdminService
} from '@setes/marketing-core';
import { criarHttpMcp } from './http.js';
import { criarMcp } from './server.js';

dotEnv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args[0] !== undefined && !['--http', '--stdio'].includes(args[0]))) {
    throw new Error('Use --stdio ou --http');
  }
  const env = parseMarketingEnv(process.env);
  const pool = createMarketingPool(env);
  try {
    // No stdio o cliente espera a resposta na hora; só o serviço HTTP aguarda o banco.
    await conferirBanco(pool, { aguardar: args[0] === '--http' });
    const admin = new TenantAdminService(pool);
    if (args[0] === '--http') {
      const porta = z.coerce.number().int().min(1).max(65_535).default(3002)
        .parse(process.env.MCP_HTTP_PORT);
      const http = criarHttpMcp(pool, (token) => admin.resolveToken(token));
      await new Promise<void>((ok, erro) => {
        http.once('error', erro);
        http.listen(porta, '127.0.0.1', ok);
      });
      const fechar = () => {
        http.close(() => { void pool.end().catch(() => { process.exitCode = 1; }); });
      };
      process.once('SIGINT', fechar);
      process.once('SIGTERM', fechar);
      console.error('MCP HTTP escutando em http://127.0.0.1:' + porta + '/mcp');
      return;
    }

    const token = env.MCP_TENANT_TOKEN;
    if (!token || !(await admin.resolveToken(token))) throw new Error('MCP_TENANT_TOKEN inválido ou inativo');
    const server = criarMcp(pool, () => admin.resolveToken(token));
    let encerrando = false;
    const fechar = () => {
      if (encerrando) return;
      encerrando = true;
      void server.close().finally(() => pool.end()).catch(() => { process.exitCode = 1; });
    };
    await server.connect(new StdioServerTransport());
    process.stdin.once('end', fechar);
    process.once('SIGINT', fechar);
    process.once('SIGTERM', fechar);
  } catch (error) {
    await pool.end();
    throw error;
  }
}

const errosDeInicio = new Set(['Use --stdio ou --http', 'MCP_TENANT_TOKEN inválido ou inativo']);
main().catch((error: unknown) => {
  if (error instanceof z.ZodError) {
    const campos = error.issues.map((issue) => issue.path.join('.') || 'MCP_HTTP_PORT').join(', ');
    console.error('Configuração inválida em ' + campos);
  } else if (error instanceof MigracaoPendente || (error instanceof Error && errosDeInicio.has(error.message))) {
    console.error(error.message);
  } else {
    console.error('Falha ao iniciar o servidor de ideias. Confira a conexão com o MySQL e o transporte escolhido.');
  }
  encerrarComFalha();
});
