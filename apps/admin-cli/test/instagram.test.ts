import type { ConexaoService, TenantAdminService } from '@setes/marketing-core';
import { afterEach, expect, it, vi } from 'vitest';
import { runAdmin } from '../src/admin.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('guarda o token da Página, e só quando ele não tem prazo', async () => {
  let prazo = 1_800_000_000;
  vi.stubEnv('INSTAGRAM_ACCESS_TOKEN', 'token-da-pessoa');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('debug_token?input_token=token-da-pagina')
    ? { data: { expires_at: prazo } }
    : { data: [{ access_token: 'token-da-pagina', instagram_business_account: { id: '17841400000000001', username: 'webmastersetes' } }] })));
  const saida = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const context = { tenantId: 1 };
  const admin = { bySlug: async () => context } as unknown as TenantAdminService;
  const salvar = vi.fn();
  const ligar = () => runAdmin(admin, 'tenant:instagram', ['--slug', 'setes'], '', { salvar } as unknown as ConexaoService);

  await expect(ligar()).rejects.toThrow('vence logo');
  expect(salvar).not.toHaveBeenCalled();
  prazo = 0;
  await ligar();
  expect(salvar).toHaveBeenCalledExactlyOnceWith(context, { token: 'token-da-pagina', conta: '17841400000000001' });
  expect(saida.mock.calls).toEqual([['Instagram ligado: @webmastersetes']]);
});
