import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { TenantConfigSchema } from '../config/tenant-config.js';
import type { MarketingPool } from './pool.js';
import { TenantAdminService, TenantInputSchema } from '../tenant/admin.js';

const TenantSeedSchema = z.object({
  tenant: TenantInputSchema.extend({ id: z.number().int().min(1).max(2_147_483_647) }),
  config: TenantConfigSchema
});

export type TenantSeed = z.infer<typeof TenantSeedSchema>;

export async function loadTenantSeed(path: string): Promise<TenantSeed> {
  const raw = JSON.parse(await readFile(path, 'utf8')) as unknown;
  return TenantSeedSchema.parse(raw);
}

export async function seedTenant(pool: MarketingPool, seed: TenantSeed): Promise<void> {
  await new TenantAdminService(pool).create(seed.tenant, seed.config, seed.tenant.id);
}
