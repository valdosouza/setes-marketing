import { describe, expect, it } from 'vitest';
import { TenantConfigSchema } from '../src/config/tenant-config.js';
import seed from '../../../db/seeds/tenant-setes.json';

describe('TenantConfigSchema', () => {
  it('aceita o seed da Setes', () => {
    expect(() => TenantConfigSchema.parse(seed.config)).not.toThrow();
  });

  it('recusa pesos que não somam 100%', () => {
    const invalid = structuredClone(seed.config);
    invalid.pilares[0].peso_percentual = 31;

    expect(() => TenantConfigSchema.parse(invalid)).toThrow(/100%/);
  });
});
