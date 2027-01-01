import { expect, it } from 'vitest';
import { cicloDaSemana, inicioSemanaIso, limitesDoMes, periodoDaSemana, proximaSemanaIso, semanaIso } from '../src/editorial/calendario.js';
import { ideiaStatus, postStatus, transicaoIdeia, transicaoPost, transicaoSemana } from '../src/editorial/estados.js';
import seed from '../../../db/seeds/tenant-setes.json';

const ideiasValidas = [
  'capturada:classificada', 'capturada:descartada', 'capturada:usada', 'classificada:descartada',
  'classificada:usada', 'classificada:em_pauta', 'em_pauta:classificada', 'em_pauta:usada', 'descartada:capturada'
];
const postsValidos = [
  'rascunho:aguardando_aprovacao', 'rascunho:descartado', 'aguardando_aprovacao:aprovado',
  'aguardando_aprovacao:rascunho', 'aguardando_aprovacao:descartado', 'aprovado:agendado',
  'aprovado:rascunho', 'agendado:publicado', 'agendado:falhou', 'agendado:rascunho',
  'falhou:agendado', 'falhou:rascunho', 'falhou:descartado'
];

it.each(ideiaStatus.flatMap((de) => ideiaStatus.map((para) => [de, para] as const)))(
  'ideia %s → %s', (de, para) => {
    const mudar = () => transicaoIdeia(de, para);
    if (ideiasValidas.includes(de + ':' + para)) expect(mudar()).toBe(para);
    else expect(mudar).toThrow(/Transição inválida/);
  }
);

it.each(postStatus.flatMap((de) => postStatus.map((para) => [de, para] as const)))(
  'post %s → %s', (de, para) => {
    const mudar = () => transicaoPost(de, para);
    if (postsValidos.includes(de + ':' + para)) expect(mudar()).toBe(para);
    else expect(mudar).toThrow(/Transição inválida/);
  }
);

it('aplica as transições permitidas da semana', () => {
  expect(transicaoSemana('aberta', 'pronta')).toBe('pronta');
  expect(transicaoSemana('pronta', 'aberta')).toBe('aberta');
  expect(transicaoSemana('pronta', 'aprovada')).toBe('aprovada');
  expect(() => transicaoSemana('aberta', 'aprovada')).toThrow();
  expect(() => transicaoSemana('aprovada', 'aberta')).toThrow();
});

it.each([['2026-W43', 'D'], ['2026-W44', 'A'], ['2026-W45', 'B'], ['2026-W48', 'A'], ['2027-W01', 'B'], ['2027-W04', 'A'], ['2027-W52', 'A']])(
  'aplica o rodízio para %s', (semana, ciclo) => {
    expect(cicloDaSemana(seed.config, semana).rotulo).toBe(ciclo);
  }
);

it('valida a semana 53 e usa o fuso do cliente na virada da semana e do mês', () => {
  expect(new Date(inicioSemanaIso('2026-W53')).toISOString()).toBe('2026-12-28T00:00:00.000Z');
  for (const invalida of ['2026-W00', '2026-W54', '2025-W53', '2026-10-26']) {
    expect(() => inicioSemanaIso(invalida)).toThrow('Semana ISO inválida');
  }
  const madrugada = new Date('2026-11-02T01:00:00Z');
  expect(proximaSemanaIso(madrugada, 'America/Sao_Paulo')).toBe('2026-W45');
  expect(proximaSemanaIso(madrugada, 'UTC')).toBe('2026-W46');
  expect(semanaIso(new Date('2027-01-01T12:00:00Z'), 'America/Sao_Paulo')).toBe('2026-W53');
  expect(proximaSemanaIso(new Date('2027-01-01T12:00:00Z'), 'America/Sao_Paulo')).toBe('2027-W01');
  expect(periodoDaSemana('2027-W52')).toBe('27/12 a 2/1');
  const { inicio, fim } = limitesDoMes(new Date('2026-11-01T01:00:00Z'), 'America/Sao_Paulo');
  expect(inicio.toISOString()).toBe('2026-10-01T03:00:00.000Z');
  expect(fim.toISOString()).toBe('2026-11-01T03:00:00.000Z');
});
