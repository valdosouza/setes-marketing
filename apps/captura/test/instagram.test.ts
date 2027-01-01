import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { Instagram } from '../src/instagram.js';
import { criarImagensPublicas, lerImagemPublica } from '../src/publico.js';

const responder = (corpo: unknown, status = 200) => vi.fn<typeof fetch>(async () => Response.json(corpo, { status }));

it('separa os erros do Instagram e não expõe token nem resposta', async () => {
  for (const [code, motivo, permanente] of [
    [190, 'autorizacao', true], [10, 'autorizacao', true], [9, 'limite', true], [9004, 'imagem', false], [1, 'instagram', false]
  ] as const) {
    const erro = await new Instagram('token-secreto', responder({ error: { code, message: 'token-secreto' } }, 400))
      .situacao('1').catch((e: unknown) => e);
    expect(erro).toMatchObject({ motivo, permanente, codigo: code });
    expect(String(erro)).not.toContain('token-secreto');
  }
  const queda = new Instagram('token-secreto', async () => { throw new Error('https://x/?access_token=token-secreto'); });
  await expect(queda.contas()).rejects.toThrow('Falha no Instagram: instagram');
});

it('lista as contas ligadas às Páginas e recusa identificador que perdeu precisão', async () => {
  const id = '17841400000000001';
  const requisitar = responder({ data: [
    { id: '1', access_token: 'token-da-pagina', instagram_business_account: { id, username: 'setes' } },
    { id: '2', access_token: 'pagina-sem-instagram' }, { id: '3', instagram_business_account: { id: '9', username: 'sem_acesso' } }
  ] });
  expect(await new Instagram('token-secreto', requisitar).contas()).toEqual([{ conta: id, usuario: 'setes', token: 'token-da-pagina' }]);
  expect(String(requisitar.mock.calls[0]?.[0])).toBe(
    'https://graph.facebook.com/v27.0/me/accounts?fields=access_token,instagram_business_account{id,username}&limit=100');
  await expect(new Instagram('t', responder({ data: [
    { access_token: 't', instagram_business_account: { id: Number(id), username: 'setes' } }
  ] })).contas()).rejects.toThrow();
  expect(await new Instagram('t', responder({ id: '1', instagram_business_account: { id } })).contaDaPagina()).toBe(id);
  expect(await new Instagram('t', responder({ id: '1' })).contaDaPagina()).toBeUndefined();
  expect(await new Instagram('t', responder({ data: { expires_at: 0 } })).semPrazo('p')).toBe(true);
  expect(await new Instagram('t', responder({ data: { expires_at: 1_800_000_000 } })).semPrazo('p')).toBe(false);
  expect(await new Instagram('t', responder({ id: '1', permalink: 'https://outro.exemplo/p/1/' })).link('1')).toBeNull();
});

it('serve só imagem exposta, pelo nome exato e por até uma hora', async () => {
  const raiz = await mkdtemp(join(tmpdir(), 'publico-'));
  try {
    for (const origem of ['http://exemplo.test', 'https://exemplo.test/caminho']) {
      expect(() => criarImagensPublicas(raiz, origem)).toThrow('PUBLICACAO_URL');
    }
    const publicas = criarImagensPublicas(raiz, 'https://exemplo.test/');
    const { urls, remover } = await publicas.expor([Buffer.from('um'), Buffer.from('dois')]);
    const nomes = urls.map((url) => url.replace('https://exemplo.test/publico/', ''));
    expect(new Set(nomes).size).toBe(2);
    expect((await lerImagemPublica(raiz, nomes[1]!))?.toString()).toBe('dois');
    await mkdir(join(raiz, '1'));
    await writeFile(join(raiz, '1', 'a'.repeat(43) + '.jpg'), 'privada');
    for (const nome of ['../1/' + 'a'.repeat(43) + '.jpg', 'a'.repeat(43) + '.jpg', '', nomes[0] + '?x=1']) {
      expect(await lerImagemPublica(raiz, nome)).toBeUndefined();
    }
    const antiga = new Date(Date.now() - 61 * 60 * 1000);
    await utimes(join(raiz, 'publico', nomes[0]!), antiga, antiga);
    expect(await lerImagemPublica(raiz, nomes[0]!)).toBeUndefined();
    await remover();
    expect(await lerImagemPublica(raiz, nomes[1]!)).toBeUndefined();
  } finally {
    await rm(raiz, { recursive: true, force: true });
  }
});
