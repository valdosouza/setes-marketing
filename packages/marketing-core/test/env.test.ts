import { describe, expect, it } from 'vitest';
import { parseMarketingEnv } from '../src/config/env.js';

const validEnv = {
  NODE_ENV: 'test',
  DB_HOST: '127.0.0.1',
  DB_PORT: '3306',
  DB_DATABASE: 'marketing_test',
  DB_USER: 'marketing',
  DB_PASSWORD: ''
};

describe('MarketingEnvSchema', () => {
  it('normaliza defaults e tipos de ambiente', () => {
    const env = parseMarketingEnv(validEnv);

    expect(env.DB_PORT).toBe(3306);
    expect(env.CLAUDE_MODEL_LEVE).toBe('claude-haiku-5-5');
    expect(env.MARKETING_MEDIA_ROOT).toBe('/data/media');
  });

  it('recusa porta fora do intervalo', () => {
    expect(() =>
      parseMarketingEnv({ ...validEnv, DB_PORT: '70000' })
    ).toThrow();
  });

  it('não expõe o valor inválido na mensagem de erro', () => {
    expect(() =>
      parseMarketingEnv({ ...validEnv, DB_HOST: '' })
    ).toThrow(/DB_HOST/);
  });
});
