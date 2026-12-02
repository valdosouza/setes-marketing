import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { requireTenantContext, type TenantContext } from './tenant/context.js';

export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export function generateSecret(): string {
  return randomBytes(32).toString('base64url');
}

function decodeKey(key: string): Buffer {
  const bytes = Buffer.from(key, 'base64');
  if (bytes.length !== 32 || bytes.toString('base64') !== key) {
    throw new Error('MASTER_KEY deve ter 32 bytes em Base64');
  }
  return bytes;
}

function credentialScope(context: TenantContext, provider: string): Buffer {
  return Buffer.from(`tenant:${requireTenantContext(context).tenantId}:${provider}`);
}

export function encryptCredential(
  text: string, key: string, context: TenantContext, provider: string
): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', decodeKey(key), nonce);
  cipher.setAAD(credentialScope(context, provider));
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const envelope = Buffer.concat([Buffer.from([1]), nonce, cipher.getAuthTag(), encrypted]);
  if (envelope.length > 4096) throw new Error('Credencial excede o tamanho permitido');
  return envelope;
}

export function decryptCredential(
  envelope: Buffer, key: string, context: TenantContext, provider: string
): string {
  if (envelope.length < 29 || envelope[0] !== 1) throw new Error('Credencial inválida');
  const decipher = createDecipheriv('aes-256-gcm', decodeKey(key), envelope.subarray(1, 13));
  decipher.setAAD(credentialScope(context, provider));
  decipher.setAuthTag(envelope.subarray(13, 29));
  try {
    return Buffer.concat([decipher.update(envelope.subarray(29)), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Falha ao autenticar a credencial');
  }
}
