import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { ArmazenarMidia, CarregarArte } from '@setes/marketing-core';

export function armazenamentoLocal(root: string): ArmazenarMidia {
  const configurado = resolve(root);
  return async (contexto, chave, arquivo) => {
    const extensao = arquivo.extensao;
    if (!/^[a-z0-9]{1,8}$/.test(extensao)) throw new Error('Extensão de arquivo inválida');
    await mkdir(configurado, { recursive: true, mode: 0o700 });
    const base = await realpath(configurado);
    const tenant = String(contexto.tenantId);
    const pasta = join(base, tenant);
    await mkdir(pasta, { recursive: true, mode: 0o700 });
    const tipo = await lstat(pasta);
    if (!tipo.isDirectory() || tipo.isSymbolicLink()) throw new Error('Pasta de mídia inválida');
    const nome = createHash('sha256').update(chave).digest('hex') + '.' + extensao;
    const temporario = join(pasta, '.' + randomUUID() + '.tmp');
    try {
      await writeFile(temporario, arquivo.bytes, { flag: 'wx', mode: 0o600 });
      await rename(temporario, join(pasta, nome));
    } finally {
      await rm(temporario, { force: true });
    }
    return tenant + '/' + nome;
  };
}

/** Lê as imagens da arte só da pasta do cliente e confere que são as gravadas. */
export function leitorDeArte(raiz: string) {
  return (async (context, imagens) => Promise.all(imagens.map(async (meta) => {
    if (!meta.caminho.startsWith(context.tenantId + '/') || !/^\d+\/[a-f0-9]{64}\.png$/.test(meta.caminho)) {
      throw new Error('Arte fora da pasta do cliente');
    }
    const bytes = await readFile(join(raiz, meta.caminho));
    if (createHash('sha256').update(bytes).digest('hex') !== meta.sha256) throw new Error('Arte alterada');
    return bytes;
  }))) satisfies CarregarArte;
}
