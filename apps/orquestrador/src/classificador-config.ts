import { z } from 'zod';

const dinheiro = z.string().trim().min(1).pipe(z.coerce.number().finite().nonnegative().max(500));
const tarifaOpcional = z.preprocess((valor) => valor === '' ? undefined : valor, dinheiro.optional());
const claudeSchema = z.object({
  ANTHROPIC_API_KEY: z.string().trim().min(1),
  ANTHROPIC_MODEL: z.preprocess((valor) => valor === '' ? undefined : valor, z.string().trim().min(1).optional()),
  CLAUDE_MODEL_LEVE: z.string().trim().min(1).optional(),
  CLAUDE_USD_ENTRADA: tarifaOpcional,
  CLAUDE_USD_SAIDA: tarifaOpcional,
  CLAUDE_USD_CACHE_LEITURA: tarifaOpcional,
  CLAUDE_USD_CACHE_ESCRITA: tarifaOpcional
});

function configurarClaude(env: Record<string, unknown>) {
  const config = claudeSchema.parse(env);
  const modelo = config.ANTHROPIC_MODEL ?? config.CLAUDE_MODEL_LEVE ?? 'claude-haiku-5-5';
  const entrada = config.CLAUDE_USD_ENTRADA;
  const saida = config.CLAUDE_USD_SAIDA;
  const cacheLeitura = config.CLAUDE_USD_CACHE_LEITURA;
  const cacheEscrita = config.CLAUDE_USD_CACHE_ESCRITA;
  const todas = entrada !== undefined && saida !== undefined && cacheLeitura !== undefined && cacheEscrita !== undefined;
  if (!todas && (modelo !== 'claude-haiku-5-5' ||
      [entrada, saida, cacheLeitura, cacheEscrita].some((valor) => valor !== undefined))) {
    throw new Error('Informe as quatro tarifas para o modelo Claude configurado');
  }
  return {
    provedor: 'anthropic', apiKey: config.ANTHROPIC_API_KEY, modelo,
    tarifas: todas ? { entrada, saida, cacheLeitura, cacheEscrita } : undefined
  } as const;
}

export type ConfiguracaoClaude = ReturnType<typeof configurarClaude>;

export function configurarClassificador(env: Record<string, unknown>) {
  const { IA_PROVEDOR } = z.object({
    IA_PROVEDOR: z.enum(['anthropic', 'openai']).default('anthropic')
  }).parse(env);
  return IA_PROVEDOR === 'anthropic' ? configurarClaude(env) : { provedor: 'openai' } as const;
}

export function configurarGerador(
  env: Record<string, unknown>, classificador: ReturnType<typeof configurarClassificador>
) {
  const { IA_PROVEDOR_GERACAO } = z.object({
    IA_PROVEDOR_GERACAO: z.enum(['anthropic', 'openai']).default('openai')
  }).parse(env);
  if (IA_PROVEDOR_GERACAO === 'openai') return undefined;
  return classificador.provedor === 'anthropic' ? classificador : configurarClaude(env);
}
