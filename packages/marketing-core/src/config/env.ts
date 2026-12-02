import { z } from 'zod';

const portSchema = z.coerce.number().int().min(1).max(65_535);
const optionalSecret = z.preprocess((value) => value === '' ? undefined : value, z.string().min(1).optional());

export const MarketingEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DB_HOST: z.string().trim().min(1),
  DB_PORT: portSchema.default(3306),
  DB_DATABASE: z.string().trim().min(1),
  DB_USER: z.string().trim().min(1),
  DB_PASSWORD: z.string(),
  MASTER_KEY: optionalSecret,
  CLAUDE_MODEL_LEVE: z.string().trim().min(1).default('claude-haiku-5-5'),
  CLAUDE_MODEL_CRIATIVO: z.string().trim().min(1).default('claude-sonnet-5-5'),
  TELEGRAM_BOT_TOKEN: optionalSecret,
  TELEGRAM_WEBHOOK_SECRET: optionalSecret,
  REDIS_URL: z.string().url().optional(),
  MARKETING_MEDIA_ROOT: z.string().trim().min(1).default('/data/media'),
  MCP_TENANT_TOKEN: optionalSecret
});

export type MarketingEnv = z.infer<typeof MarketingEnvSchema>;

export function parseMarketingEnv(
  input: Record<string, unknown>
): MarketingEnv {
  return MarketingEnvSchema.parse(input);
}
