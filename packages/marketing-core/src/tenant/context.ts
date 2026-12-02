export class TenantContext {
  private constructor(public readonly tenantId: number) {}

  static create(tenantId: number): TenantContext {
    if (!Number.isInteger(tenantId) || tenantId <= 0 || tenantId > 2_147_483_647) {
      throw new Error('tenantId deve caber em um INT positivo do MySQL');
    }

    const context = new TenantContext(tenantId);
    Object.freeze(context);
    return context;
  }
}

export function requireTenantContext(
  context: TenantContext | undefined
): TenantContext {
  if (!(context instanceof TenantContext)) {
    throw new Error('TenantContext é obrigatório');
  }

  return context;
}
