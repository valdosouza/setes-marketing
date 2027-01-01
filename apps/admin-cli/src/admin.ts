import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { Instagram } from '@setes/captura/instagram';
import { ConexaoService, TenantAdminService } from '@setes/marketing-core';
import { lerSegredo } from './segredo.js';

export const adminHelp = `pnpm admin tenant:list
pnpm admin tenant:create --arquivo cliente.json
pnpm admin tenant:config --slug CLIENTE [--arquivo config.json]
pnpm admin tenant:link-code --slug CLIENTE [--papel aprovador|colaborador]
pnpm admin tenant:mcp-token --slug CLIENTE [--descricao DESCRIÇÃO]
pnpm admin tenant:revoke-token --slug CLIENTE --id ID
pnpm admin tenant:instagram --slug CLIENTE [--se-ausente]
pnpm admin tenant:suspend --slug CLIENTE
pnpm admin tenant:export --slug CLIENTE
pnpm admin tenant:purge --slug CLIENTE`;

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`Informe --${name}`);
  return value;
}

async function readJson(path: string): Promise<unknown> {
  const text = await readFile(path, 'utf8');
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error('O arquivo informado não contém JSON válido');
  }
}

export async function runAdmin(
  admin: TenantAdminService, command: string | undefined, args: string[], mediaRoot: string, conexoes?: ConexaoService
): Promise<void> {
  const string = { type: 'string' } as const;
  const slug = { slug: string };
  const options = {
    'tenant:list': {},
    'tenant:create': { arquivo: string },
    'tenant:config': { ...slug, arquivo: string },
    'tenant:link-code': { ...slug, papel: string },
    'tenant:mcp-token': { ...slug, descricao: string },
    'tenant:revoke-token': { ...slug, id: string },
    'tenant:instagram': { ...slug, 'se-ausente': { type: 'boolean' } as const },
    'tenant:suspend': slug,
    'tenant:export': slug,
    'tenant:purge': slug
  };
  if (!command || !Object.hasOwn(options, command)) throw new Error(adminHelp);
  const commandOptions: Record<string, { type: 'string' | 'boolean' }> = options[command as keyof typeof options];
  const { values } = parseArgs({ args, options: commandOptions });
  const value = (name: string) => {
    const option = values[name];
    return typeof option === 'string' ? option : undefined;
  };
  const file = value('arquivo');
  const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));
  if (command === 'tenant:list') {
    print(await admin.list());
    return;
  }
  if (command === 'tenant:create') {
    const data = await readJson(required(file, 'arquivo'));
    if (!data || typeof data !== 'object' || !('tenant' in data) || !('config' in data)) {
      throw new Error('O arquivo precisa das propriedades tenant e config');
    }
    print(await admin.create(data.tenant, data.config));
    return;
  }
  const context = await admin.bySlug(required(value('slug'), 'slug'));
  switch (command) {
    case 'tenant:config':
      print(file
        ? { version: await admin.setConfig(context, await readJson(file)) }
        : await admin.config(context));
      break;
    case 'tenant:link-code': {
      const role = value('papel');
      if (role !== undefined && role !== 'aprovador' && role !== 'colaborador') {
        throw new Error('Papel inválido');
      }
      print(await admin.linkCode(context, role));
      break;
    }
    case 'tenant:mcp-token':
      print(await admin.mcpToken(context, value('descricao')));
      break;
    case 'tenant:revoke-token': {
      const id = Number(required(value('id'), 'id'));
      if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) throw new Error('ID inválido');
      print({ revoked: await admin.revokeToken(context, id) });
      break;
    }
    case 'tenant:instagram': {
      if (!conexoes) throw new Error('Defina MASTER_KEY para guardar a autorização cifrada');
      if (values['se-ausente'] && await conexoes.obter(context)) {
        console.log('Instagram já ligado. Nada mudou.');
        break;
      }
      const token = process.env.INSTAGRAM_ACCESS_TOKEN?.trim() || await lerSegredo('Cole o token do Instagram (não aparece na tela): ');
      const { conta, usuario } = await new Instagram(token).perfil();
      // O token gerado no painel da Meta vale 60 dias. O orquestrador renova quando faltam 30.
      await conexoes.salvar(context, { token, conta, expiraEm: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000) });
      console.log('Instagram ligado: @' + usuario);
      break;
    }
    case 'tenant:suspend':
      await admin.suspend(context);
      console.log('Cliente suspenso');
      break;
    case 'tenant:export':
      print(await admin.export(context));
      break;
    case 'tenant:purge': {
      if (!process.stdin.isTTY) throw new Error('Confirme a saída em um terminal interativo');
      const input = createInterface({ input: process.stdin, output: process.stderr });
      try {
        const confirmation = await input.question('Digite o slug do cliente para confirmar a anonimização: ');
        await admin.purge(context, confirmation, mediaRoot);
      } finally {
        input.close();
      }
      console.log('Dados do cliente anonimizados');
      break;
    }
  }
}
