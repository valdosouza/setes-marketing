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

  it('recusa arte com série ou palavra fora do plano', () => {
    for (const item of [{ serie: 'inventada', palavra: 'NOTA' }, { serie: 'nota_sem_susto', palavra: 'OUTRA' }]) {
      expect(() => TenantConfigSchema.parse({ ...seed.config, arte: { modelo: 'setes', palavras: [item] } }))
        .toThrow(/fora do plano/);
    }
  });

  it('recusa pesos que não somam 100%', () => {
    const invalid = structuredClone(seed.config);
    invalid.pilares[0].peso_percentual = 31;

    expect(() => TenantConfigSchema.parse(invalid)).toThrow(/100%/);
  });
});
