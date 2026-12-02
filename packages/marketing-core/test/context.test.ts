import { describe, expect, it } from 'vitest';
import { TenantContext, requireTenantContext } from '../src/tenant/context.js';

describe('TenantContext', () => {
  it('cria um contexto para um tenant válido', () => {
    const context = TenantContext.create(1);

    expect(context.tenantId).toBe(1);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'recusa tenantId inválido: %s',
    (tenantId) => {
      expect(() => TenantContext.create(tenantId)).toThrow();
    }
  );

  it('exige contexto antes de uma operação escopada', () => {
    expect(() => requireTenantContext(undefined)).toThrow(
      'TenantContext é obrigatório'
    );
  });
});
