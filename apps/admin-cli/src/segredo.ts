import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

/** Lê um segredo do terminal sem mostrar o que foi digitado. */
export async function lerSegredo(pergunta: string): Promise<string> {
  if (!process.stdin.isTTY) throw new Error('Defina INSTAGRAM_ACCESS_TOKEN ou rode em um terminal interativo');
  process.stderr.write(pergunta);
  const mudo = new Writable({ write(_parte, _codificacao, pronto) { pronto(); } });
  const entrada = createInterface({ input: process.stdin, output: mudo, terminal: true });
  try {
    return (await entrada.question('')).trim();
  } finally {
    entrada.close();
    process.stderr.write('\n');
  }
}
