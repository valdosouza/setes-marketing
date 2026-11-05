import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { AdminError, type TenantAdminService } from '@setes-marketing/core';

/**
 * Camada fina sobre TenantAdminService (D-M7): só lê argumentos, chama o core
 * e formata a saída. Nenhuma regra de negócio aqui.
 */

export interface Io {
  out: (line: string) => void;
  ask: (question: string) => Promise<string>;
  now: () => Date;
}

export const HELP = `Uso: pnpm admin <comando> [opções]

  tenant:list
  tenant:create      --nome "<nome>" --slug <slug> --config <arquivo.json> [--plano interno] [--fuso America/Sao_Paulo]
  tenant:config      --slug <slug> --config <arquivo.json>         grava nova versão da configuração
  tenant:link-code   --slug <slug> [--canal telegram] [--papel aprovador|colaborador] [--horas 24]
  tenant:mcp-token   --slug <slug> [--descricao "Claude Desktop do Valdo"]
  tenant:suspend     --slug <slug> [--reativar]
  tenant:export      --slug <slug> [--saida exports/<slug>.json]   exportação LGPD
  tenant:purge       --slug <slug> [--confirmar <slug>]            saída do cliente: anonimiza (LGPD)
`;

const OPTIONS = {
  nome: { type: 'string' },
  slug: { type: 'string' },
  config: { type: 'string' },
  plano: { type: 'string' },
  fuso: { type: 'string' },
  canal: { type: 'string' },
  papel: { type: 'string' },
  horas: { type: 'string' },
  descricao: { type: 'string' },
  reativar: { type: 'boolean', default: false },
  saida: { type: 'string' },
  confirmar: { type: 'string' },
} as const;

function need(value: string | undefined, name: string): string {
  if (!value) throw new AdminError(`--${name} é obrigatório`);
  return value;
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(resolve(path), 'utf8'));
  } catch (err) {
    throw new AdminError(`Não foi possível ler ${path}: ${(err as Error).message}`);
  }
}

function fmtLocal(d: Date): string {
  return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

export async function runCommand(argv: string[], admin: TenantAdminService, io: Io): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === 'help' || cmd === '--help') {
    io.out(HELP);
    return 0;
  }
  const { values: v } = parseArgs({ args: rest, options: OPTIONS, strict: true });

  switch (cmd) {
    case 'tenant:list': {
      const list = await admin.list();
      if (!list.length) io.out('Nenhum tenant.');
      for (const t of list) io.out(`#${t.id}  ${t.slug.padEnd(20)} ${t.status.padEnd(9)} ${t.plan.padEnd(10)} ${t.name}`);
      return 0;
    }

    case 'tenant:create': {
      const t = await admin.create({
        nome: need(v.nome, 'nome'),
        slug: need(v.slug, 'slug'),
        config: readJson(need(v.config, 'config')),
        ...(v.plano ? { plano: v.plano } : {}),
        ...(v.fuso ? { fuso: v.fuso } : {}),
      });
      io.out(`Tenant criado: #${t.id} ${t.name} (${t.slug})`);
      io.out(`Próximos passos: tenant:link-code --slug ${t.slug}  e  tenant:mcp-token --slug ${t.slug}`);
      return 0;
    }

    case 'tenant:config': {
      const versao = await admin.updateConfig(need(v.slug, 'slug'), readJson(need(v.config, 'config')));
      io.out(`Configuração gravada: versão ${versao} ativa.`);
      return 0;
    }

    case 'tenant:link-code': {
      const canal = (v.canal ?? 'telegram') as 'telegram' | 'whatsapp';
      const papel = (v.papel ?? 'aprovador') as 'aprovador' | 'colaborador';
      if (!['telegram', 'whatsapp'].includes(canal)) throw new AdminError('--canal aceita telegram ou whatsapp');
      if (!['aprovador', 'colaborador'].includes(papel)) throw new AdminError('--papel aceita aprovador ou colaborador');
      const horas = v.horas ? Number(v.horas) : 24;
      if (!Number.isFinite(horas) || horas <= 0 || horas > 168) throw new AdminError('--horas entre 1 e 168');
      const { codigo, expiraEm } = await admin.linkCode(need(v.slug, 'slug'), { canal, papel, validadeHoras: horas });
      io.out(`Código de vínculo (uso único): ${codigo}`);
      io.out(`Válido até ${fmtLocal(expiraEm)} (horário de Brasília).`);
      io.out(`No ${canal}, envie ao bot:  /vincular ${codigo}`);
      io.out('Este código não será mostrado de novo.');
      return 0;
    }

    case 'tenant:mcp-token': {
      const { id, token } = await admin.mcpToken(need(v.slug, 'slug'), v.descricao);
      io.out(`Token do MCP #${id} (guarde agora — não será mostrado de novo):`);
      io.out(token);
      io.out('Use em MCP_TENANT_TOKEN (stdio) ou no cabeçalho Authorization: Bearer (HTTP).');
      return 0;
    }

    case 'tenant:suspend': {
      const t = await admin.setStatus(need(v.slug, 'slug'), v.reativar ? 'ativo' : 'suspenso');
      io.out(`Tenant ${t.slug} agora está ${t.status}.`);
      return 0;
    }

    case 'tenant:export': {
      const slug = need(v.slug, 'slug');
      const data = await admin.export(slug);
      const stamp = io.now().toISOString().slice(0, 10);
      const path = resolve(v.saida ?? `exports/${slug}-${stamp}.json`);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, JSON.stringify(data, null, 2), 'utf8');
      const total = Object.values(data.tabelas).reduce((n, rows) => n + rows.length, 0);
      io.out(`Exportados ${total} registros de ${Object.keys(data.tabelas).length} tabelas em ${path}`);
      io.out('Atenção: o arquivo contém dados pessoais do cliente. Entregue por canal seguro e apague depois.');
      return 0;
    }

    case 'tenant:purge': {
      const slug = need(v.slug, 'slug');
      const tenant = await admin.findBySlug(slug);
      if (!tenant) throw new AdminError(`Tenant não encontrado: ${slug}`);
      io.out(`ATENÇÃO: isto ANONIMIZA, sem volta, todos os dados pessoais do tenant #${tenant.id} ${tenant.name}`);
      io.out('(textos, transcrições, chats, credenciais e nome; ficam só os números de consumo e as datas).');
      const conf = v.confirmar ?? (await io.ask(`Digite o slug (${slug}) para confirmar: `));
      const { tenantId, anonimizados } = await admin.purge(slug, conf.trim());
      const total = Object.values(anonimizados).reduce((a, b) => a + b, 0);
      io.out(`Tenant #${tenantId} anonimizado: ${total} registros.`);
      io.out(`Apague também as mídias em MEDIA_ROOT/${tenantId}/.`);
      return 0;
    }

    default:
      io.out(`Comando desconhecido: ${cmd}\n`);
      io.out(HELP);
      return 2;
  }
}
