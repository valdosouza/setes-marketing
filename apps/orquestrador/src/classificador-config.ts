import { z } from 'zod';

const dinheiro = z.string().trim().min(1).pipe(z.coerce.number().finite().nonnegative().max(500));
const tarifaOpcional = z.preprocess((valor) => valor === '' ? undefined : valor, dinheiro.optional());
const claudeSchema = z.object({
  ANTHROPIC_API_KEY: z.string().trim().min(1),
  CLAUDE_MODEL_LEVE: z.string().trim().min(1).default('claude-haiku-5-5'),
  CLAUDE_USD_ENTRADA: tarifaOpcional,
  CLAUDE_USD_SAIDA: tarifaOpcional,
  CLAUDE_USD_CACHE_LEITURA: tarifaOpcional,
  CLAUDE_USD_CACHE_ESCRITA: tarifaOpcional
});

export function configurarClassificador(env: Record<string, unknown>) {
  const { IA_PROVEDOR } = z.object({
    IA_PROVEDOR: z.enum(['anthropic', 'openai']).default('anthropic')
  }).parse(env);
  if (IA_PROVEDOR === 'openai') return { provedor: IA_PROVEDOR } as const;

  const config = claudeSchema.parse(env);
  const entrada = config.CLAUDE_USD_ENTRADA;
  const saida = config.CLAUDE_USD_SAIDA;
  const cacheLeitura = config.CLAUDE_USD_CACHE_LEITURA;
  const cacheEscrita = config.CLAUDE_USD_CACHE_ESCRITA;
  const todas = entrada !== undefined && saida !== undefined && cacheLeitura !== undefined && cacheEscrita !== undefined;
  if (!todas && (config.CLAUDE_MODEL_LEVE !== 'claude-haiku-5-5' ||
      [entrada, saida, cacheLeitura, cacheEscrita].some((valor) => valor !== undefined))) {
    throw new Error('Informe as quatro tarifas para o modelo Claude configurado');
  }
  return {
    provedor: IA_PROVEDOR, apiKey: config.ANTHROPIC_API_KEY, modelo: config.CLAUDE_MODEL_LEVE,
    tarifas: todas ? { entrada, saida, cacheLeitura, cacheEscrita } : undefined
  } as const;
}
