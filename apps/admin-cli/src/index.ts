import { TenantContext } from '@setes/marketing-core';

export function createAdminContext(tenantId: number): TenantContext {
  return TenantContext.create(tenantId);
}
