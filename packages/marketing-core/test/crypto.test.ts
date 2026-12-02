import { randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import { decryptCredential, encryptCredential } from '../src/crypto.js';
import { TenantContext } from '../src/tenant/context.js';

it('autentica a credencial para o mesmo cliente e provedor', () => {
  const key = randomBytes(32).toString('base64');
  const tenant = TenantContext.create(1);
  const data = encryptCredential('credencial privada', key, tenant, 'instagram');
  expect(decryptCredential(data, key, tenant, 'instagram')).toBe('credencial privada');
  expect(encryptCredential('credencial privada', key, tenant, 'instagram')).not.toEqual(data);
  expect(() => decryptCredential(data, key, TenantContext.create(2), 'instagram')).toThrow();
  expect(() => decryptCredential(data, key, tenant, 'telegram')).toThrow();
  expect(() => decryptCredential(data, randomBytes(32).toString('base64'), tenant, 'instagram')).toThrow();
  const altered = Buffer.concat([data.subarray(0, 29), Buffer.alloc(data.length - 29)]);
  expect(() => decryptCredential(altered, key, tenant, 'instagram')).toThrow();
  expect(() => encryptCredential('teste', 'chave-invalida', tenant, 'instagram')).toThrow(/MASTER_KEY/);
});
