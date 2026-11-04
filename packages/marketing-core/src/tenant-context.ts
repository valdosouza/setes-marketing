/**
 * Contexto obrigatório de toda operação de negócio (D-M13).
 * Não existe consulta sem tenant: repositórios recebem um TenantContext
 * e o identificador do tenant nunca vem de parâmetro de ferramenta ou de usuário.
 */
export class TenantContext {
  private constructor(public readonly tenantId: number) {
    Object.freeze(this);
  }

  static of(tenantId: number): TenantContext {
    if (!Number.isSafeInteger(tenantId) || tenantId <= 0) {
      throw new TenantContextError(`tenant_id inválido: ${String(tenantId)}`);
    }
    return new TenantContext(tenantId);
  }

  /** Rótulo para logs estruturados — só o id, nunca dados do tenant. */
  toLogFields(): { tenant_id: number } {
    return { tenant_id: this.tenantId };
  }
}

export class TenantContextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantContextError';
  }
}
