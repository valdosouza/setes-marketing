import { randomBytes } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// As pastas dos clientes são numéricas, então este nome não colide com nenhuma.
const pasta = 'publico';
const nomeValido = /^[A-Za-z0-9_-]{43}\.jpg$/;
const validadeMs = 60 * 60 * 1000;

async function vencida(arquivo: string): Promise<boolean> {
  const info = await lstat(arquivo);
  return !info.isFile() || Date.now() - info.mtimeMs > validadeMs;
}

/** Só as imagens expostas para a Meta buscar, pelo nome sorteado e por no máximo uma hora. */
export async function lerImagemPublica(raiz: string, nome: string): Promise<Buffer | undefined> {
  if (!nomeValido.test(nome)) return undefined;
  const arquivo = join(raiz, pasta, nome);
  try {
    return await vencida(arquivo) ? undefined : await readFile(arquivo);
  } catch {
    return undefined;
  }
}

export function criarImagensPublicas(raiz: string, origem: string) {
  const endereco = new URL(origem);
  if (endereco.protocol !== 'https:' || endereco.origin !== origem.replace(/\/$/, '')) {
    throw new Error('PUBLICACAO_URL deve ser só a origem HTTPS do serviço');
  }
  const destino = join(raiz, pasta);
  return {
    async expor(imagens: readonly Uint8Array[]): Promise<{ urls: string[]; remover(): Promise<void> }> {
      await mkdir(destino, { recursive: true, mode: 0o700 });
      // Uma queda do processo pode deixar imagens para trás. A leitura já as recusa; aqui elas saem do disco.
      for (const nome of (await readdir(destino)).filter((item) => nomeValido.test(item))) {
        const arquivo = join(destino, nome);
        if (await vencida(arquivo).catch(() => false)) await rm(arquivo, { force: true });
      }
      const nomes = imagens.map(() => randomBytes(32).toString('base64url') + '.jpg');
      const remover = async () => { await Promise.all(nomes.map((nome) => rm(join(destino, nome), { force: true }))); };
      try {
        await Promise.all(imagens.map((bytes, n) => writeFile(join(destino, nomes[n]!), bytes, { flag: 'wx', mode: 0o600 })));
      } catch (error) {
        await remover();
        throw error;
      }
      return { urls: nomes.map((nome) => endereco.origin + '/' + pasta + '/' + nome), remover };
    }
  };
}
