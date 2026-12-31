import { afterEach, describe, expect, it, vi } from 'vitest';
import { conferirBanco, MigracaoPendente } from '../src/db/inicio.js';

type Execute = Parameters<typeof conferirBanco>[0]['execute'];
const falha = (code: string) => Object.assign(new Error(code), { code });
const banco = (...respostas: (Error | unknown[])[]) => {
  const execute = vi.fn(() => {
    const resposta = respostas.length > 1 ? respostas.shift() : respostas[0];
    return resposta instanceof Error ? Promise.reject(resposta) : Promise.resolve([resposta, []]);
  });
  return { execute: execute as unknown as Execute, chamadas: execute };
};

describe('conferirBanco', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('tenta de novo enquanto o MySQL está indisponível', async () => {
    const aviso = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const pool = banco(falha('ECONNREFUSED'), falha('PROTOCOL_CONNECTION_LOST'), [{ version: 7 }]);
    await conferirBanco(pool, { aguardar: true, intervaloMs: 1 });
    expect(pool.chamadas).toHaveBeenCalledTimes(3);
    expect(aviso).toHaveBeenCalledTimes(2);
  });

  it('não espera por falha que não se resolve sozinha', async () => {
    for (const code of ['ER_ACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR', 'ER_NO_SUCH_TABLE']) {
      const pool = banco(falha(code));
      await expect(conferirBanco(pool, { aguardar: true, intervaloMs: 1 })).rejects.toMatchObject({ code });
      expect(pool.chamadas).toHaveBeenCalledTimes(1);
    }
    await expect(conferirBanco(banco([]), { aguardar: true, intervaloMs: 1 })).rejects.toBeInstanceOf(MigracaoPendente);
  });

  it('falha na hora quando não deve aguardar', async () => {
    const pool = banco(falha('ECONNREFUSED'));
    await expect(conferirBanco(pool, { aguardar: false })).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    expect(pool.chamadas).toHaveBeenCalledTimes(1);
  });
});
