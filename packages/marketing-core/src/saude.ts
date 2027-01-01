export type Saude = { ok: boolean } & Record<string, boolean>;

/**
 * Junta conferências que só respondem sim ou não. Nenhum detalhe do erro sai daqui, porque a resposta é pública.
 * O resultado vale por alguns segundos, para que chamadas repetidas não cheguem ao banco.
 */
export function criarSaude(
  conferencias: Record<string, () => Promise<boolean>>, opcoes: { limiteMs: number; validadeMs: number }
): () => Promise<Saude> {
  let atual: Promise<Saude> | undefined;
  let venceEm = 0;

  async function conferir(executar: () => Promise<boolean>): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const limite = new Promise<boolean>((ok) => { timer = setTimeout(ok, opcoes.limiteMs, false); });
    try {
      return await Promise.race([executar(), limite]);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  return () => {
    if (!atual || Date.now() >= venceEm) {
      venceEm = Number.POSITIVE_INFINITY;
      atual = Promise.all(Object.entries(conferencias).map(async ([nome, executar]) => [nome, await conferir(executar)] as const))
        .then((itens) => {
          venceEm = Date.now() + opcoes.validadeMs;
          return { ...Object.fromEntries(itens), ok: itens.every(([, bem]) => bem) };
        });
    }
    return atual;
  };
}
