import { describe, expect, it } from 'vitest';
import { TenantConfigSchema } from '../src/config/tenant-config.js';
import seed from '../../../db/seeds/tenant-setes.json';

describe('TenantConfigSchema', () => {
  it('aceita o seed da Setes', () => {
    expect(() => TenantConfigSchema.parse(seed.config)).not.toThrow();
  });

  it('preserva o perfil do Instagram e rejeita horário ou identificadores inválidos', () => {
    const config = { ...seed.config, marca: { ...seed.config.marca, instagram: '@setes' } };
    expect(TenantConfigSchema.parse(config).marca.instagram).toBe('@setes');
    expect(() => TenantConfigSchema.parse({
      ...config, publicos: [...config.publicos, config.publicos[0]]
    })).toThrow(/repetidos/);
    expect(() => TenantConfigSchema.parse({
      ...config, horarios: { ...config.horarios, montar_semana: { dia: 'quinta', hora: '27:88' } }
    })).toThrow(/entre 00:00 e 23:59/);
    expect(() => TenantConfigSchema.parse({
      ...config, palavras_chave: [{ palavra: 'N'.repeat(21), destino: 'Exemplo' }]
    })).toThrow(/20 caracteres/);
  });

  it('recusa agenda com dia sem horário, repetido ou assunto fora do plano', () => {
    for (const dias of [
      [{ dia: 'sábado', pilares: ['ia'] }], [{ dia: 'segunda', pilares: ['inventado'] }], [{ dia: 'Segunda', pilares: ['ia'] }],
      [{ dia: 'segunda', pilares: ['ia'] }, { dia: 'segunda', pilares: ['fiscal'] }]
    ]) expect(() => TenantConfigSchema.parse({ ...seed.config, agenda: { dias } })).toThrow(/agenda|repetidos/);
  });

  it('recusa arte com série ou palavra fora do plano', () => {
    for (const item of [{ serie: 'inventada', palavra: 'NOTA' }, { serie: 'nota_sem_susto', palavra: 'OUTRA' }]) {
      expect(() => TenantConfigSchema.parse({ ...seed.config, arte: { modelo: 'setes', palavras: [item] } }))
        .toThrow(/fora do plano/);
    }
  });

  it('traz um tema por semana de 2027 e recusa tema repetido ou fora do plano', () => {
    const { calendario } = TenantConfigSchema.parse(seed.config);
    expect(calendario?.map(({ semana }) => semana))
      .toEqual(Array.from({ length: 52 }, (_, i) => '2027-W' + String(i + 1).padStart(2, '0')));
    expect(calendario?.every(({ gancho, pilar, conferir }) =>
      gancho.split(' ').length <= 8 && (pilar === 'fiscal') === Boolean(conferir))).toBe(true);
    const item = seed.config.calendario[0];
    for (const invalido of [[item, item], [{ ...item, pilar: 'outro' }], [{ ...item, ciclo: 'Z' }], [{ ...item, semana: '2027-W53' }]]) {
      expect(() => TenantConfigSchema.parse({ ...seed.config, calendario: invalido })).toThrow();
    }
  });

  it('recusa pesos que não somam 100%', () => {
    const invalid = structuredClone(seed.config);
    invalid.pilares[0].peso_percentual = 31;

    expect(() => TenantConfigSchema.parse(invalid)).toThrow(/100%/);
  });
});
