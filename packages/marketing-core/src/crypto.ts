import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt } from 'node:crypto';

/**
 * Formato do segredo cifrado (D-M16), versionado para permitir troca de algoritmo:
 *   [1 byte versão=1][12 bytes IV][16 bytes tag][N bytes texto cifrado]
 * AES-256-GCM: confidencialidade + integridade (qualquer alteração derruba a decifragem).
 */
const VERSION = 1;
const IV_LEN = 12;
const TAG_LEN = 16;

export class CryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CryptoError';
  }
}

function keyFrom(masterKeyBase64: string): Buffer {
  const key = Buffer.from(masterKeyBase64, 'base64');
  if (key.length !== 32) throw new CryptoError('MASTER_KEY precisa ter 32 bytes');
  return key;
}

export function encryptSecret(plain: string, masterKeyBase64: string, aad?: string): Buffer {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(masterKeyBase64), iv);
  if (aad) cipher.setAAD(Buffer.from(aad, 'utf8'));
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), enc]);
}

/**
 * `aad` amarra o segredo ao seu dono (ex.: "tenant:1:instagram"): um segredo
 * copiado para a linha de outro tenant não decifra.
 */
export function decryptSecret(blob: Buffer, masterKeyBase64: string, aad?: string): string {
  if (blob.length < 1 + IV_LEN + TAG_LEN || blob[0] !== VERSION) {
    throw new CryptoError('Segredo cifrado em formato desconhecido');
  }
  const iv = blob.subarray(1, 1 + IV_LEN);
  const tag = blob.subarray(1 + IV_LEN, 1 + IV_LEN + TAG_LEN);
  const data = blob.subarray(1 + IV_LEN + TAG_LEN);
  try {
    const decipher = createDecipheriv('aes-256-gcm', keyFrom(masterKeyBase64), iv);
    if (aad) decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    throw new CryptoError('Não foi possível decifrar: chave errada ou dado adulterado');
  }
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Alfabeto sem caracteres confundíveis (0/O, 1/I/L) — o código é digitado no celular. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Código de vínculo legível: ex. "K7QM-2XPA". */
export function generateLinkCode(groups = 2, groupSize = 4): string {
  const parts: string[] = [];
  for (let g = 0; g < groups; g++) {
    let s = '';
    for (let i = 0; i < groupSize; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    parts.push(s);
  }
  return parts.join('-');
}

/** Normaliza o que a pessoa digitou: maiúsculas, sem espaços, hífen opcional. */
export function normalizeLinkCode(input: string): string {
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
}

/** Token de acesso do MCP: prefixo identificável + 32 bytes aleatórios. */
export function generateAccessToken(prefix = 'smk'): string {
  return `${prefix}_${randomBytes(32).toString('base64url')}`;
}
