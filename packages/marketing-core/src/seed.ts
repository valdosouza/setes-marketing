import { readFileSync } from 'node:fs';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { TenantAdminService, type TenantRow } from './admin/tenant-admin.js';

const SeedFileSchema = z.object({
  tenant: z.object({
    id: z.number().int().positive().optional(),
    nome: z.string().min(1),
    slug: z.string().min(1),
    plano: z.string().optional(),
    fuso: z.string().optional(),
  }),
  config: z.unknown(),
});

export function readSeedFile(path: string): z.infer<typeof SeedFileSchema> {
  return SeedFileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

/**
 * Cria o tenant do arquivo de seed se ainda não existir (idempotente).
 * Usa o mesmo caminho de criação de qualquer cliente: TenantAdminService.create.
 */
export async function seedTenant(pool: Pool, path: string): Promise<{ created: boolean; tenant: TenantRow }> {
  const seed = readSeedFile(path);
  const admin = new TenantAdminService(pool);
  const existing = await admin.findBySlug(seed.tenant.slug);
  if (existing) return { created: false, tenant: existing };
  const tenant = await admin.create({
    nome: seed.tenant.nome,
    slug: seed.tenant.slug,
    config: seed.config,
    ...(seed.tenant.id !== undefined ? { id: seed.tenant.id } : {}),
    ...(seed.tenant.plano ? { plano: seed.tenant.plano } : {}),
    ...(seed.tenant.fuso ? { fuso: seed.tenant.fuso } : {}),
  });
  return { created: true, tenant };
}
