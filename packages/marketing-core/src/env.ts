import { existsSync } from 'node:fs';
import { z } from 'zod';

/**
 * Variáveis de ambiente agrupadas por responsabilidade.
 * Cada app valida apenas os grupos que usa, e falha ao subir se faltar algo.
 */

export const DbEnvSchema = z.object({
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().default(''),
  DB_DATABASE: z
    .string()
    .regex(/^[a-zA-Z0-9_]+$/, 'DB_DATABASE aceita só letras, números e _')
    .default('marketing'),
});
export type DbEnv = z.infer<typeof DbEnvSchema>;

export const CryptoEnvSchema = z.object({
  MASTER_KEY: z
    .string()
    .min(1, 'MASTER_KEY é obrigatória')
    .refine((v) => Buffer.from(v, 'base64').length === 32, {
      message: 'MASTER_KEY precisa ter 32 bytes em base64',
    }),
});
export type CryptoEnv = z.infer<typeof CryptoEnvSchema>;

export const MediaEnvSchema = z.object({
  MEDIA_ROOT: z.string().min(1).default('/data/media'),
});

export const TelegramEnvSchema = z.object({
  TELEGRAM_BOT_TOKEN: z.string().min(1),
  TELEGRAM_WEBHOOK_SECRET: z.string().min(16),
  PUBLIC_BASE_URL: z.url().optional(),
});

export const RedisEnvSchema = z.object({
  REDIS_URL: z.string().min(1),
});

export const AnthropicEnvSchema = z.object({
  ANTHROPIC_API_KEY: z.string().min(1),
  CLAUDE_MODEL_LEVE: z.string().min(1).default('claude-haiku-5-5'),
  CLAUDE_MODEL_CRIATIVO: z.string().min(1).default('claude-sonnet-5-5'),
});

export const OpenAiEnvSchema = z.object({
  OPENAI_API_KEY: z.string().min(1),
  WHISPER_MODEL: z.string().min(1).default('whisper-1'),
});

export const McpEnvSchema = z.object({
  MCP_TENANT_TOKEN: z.string().min(1).optional(),
  MCP_HTTP_HOST: z.string().default('127.0.0.1'),
  MCP_HTTP_PORT: z.coerce.number().int().positive().default(8787),
});

export class EnvError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Configuração de ambiente inválida:\n  - ${issues.join('\n  - ')}`);
    this.name = 'EnvError';
  }
}

/**
 * Valida um grupo de variáveis. A mensagem de erro cita só o NOME da variável,
 * nunca o valor, para não vazar segredo em log (D-M9).
 */
export function loadEnv<S extends z.ZodType>(
  schema: S,
  source: NodeJS.ProcessEnv = process.env,
): z.infer<S> {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    throw new EnvError(
      parsed.error.issues.map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`),
    );
  }
  return parsed.data;
}

/** Carrega o .env da pasta atual, se existir (Node 22: process.loadEnvFile). */
export function loadDotEnv(path = '.env'): void {
  if (existsSync(path)) process.loadEnvFile(path);
}
