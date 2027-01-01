import type { TenantConfig } from '../config/tenant-config.js';

type Posicao = { dia: string; formato: TenantConfig['semana_padrao'][number]['formatos'][number] };

// Reorganiza posições já ocupadas quando um formato cabe em mais de uma delas.
export function postsCabemNaSemana(posts: Posicao[], agenda: TenantConfig['semana_padrao']): boolean {
  if (posts.length > agenda.length) return false;
  const ocupadas = new Map<number, Posicao>();
  function encaixar(post: Posicao, visitadas: Set<number>): boolean {
    for (const [indice, { dia, formatos }] of agenda.entries()) {
      if (dia !== post.dia || !formatos.includes(post.formato) || visitadas.has(indice)) continue;
      visitadas.add(indice);
      const atual = ocupadas.get(indice);
      if (!atual || encaixar(atual, visitadas)) {
        ocupadas.set(indice, post);
        return true;
      }
    }
    return false;
  }
  return posts.every((post) => encaixar(post, new Set()));
}

export const diasDaSemana = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
const diaMs = 86_400_000;
const semanaMs = 7 * diaMs;

function segundaDaPrimeiraSemana(ano: number): number {
  const dia = new Date(0);
  dia.setUTCFullYear(ano, 0, 4);
  dia.setUTCDate(dia.getUTCDate() - (dia.getUTCDay() + 6) % 7);
  return dia.getTime();
}

export function inicioSemanaIso(semana: string): number {
  if (!/^\d{4}-W\d{2}$/.test(semana)) throw new Error('Semana ISO inválida');
  const ano = Number(semana.slice(0, 4));
  const numero = Number(semana.slice(6));
  const inicio = segundaDaPrimeiraSemana(ano) + (numero - 1) * semanaMs;
  if (ano < 1 || numero < 1 || inicio >= segundaDaPrimeiraSemana(ano + 1)) {
    throw new Error('Semana ISO inválida');
  }
  return inicio;
}

export function cicloDaSemana({ rodizio, calendario }: Pick<TenantConfig, 'rodizio' | 'calendario'>, semana: string) {
  const inicio = inicioSemanaIso(semana);
  const planejado = calendario?.find((item) => item.semana === semana)?.ciclo;
  const doCalendario = rodizio.ciclos.find(({ rotulo }) => rotulo === planejado);
  if (doCalendario) return doCalendario;
  const distancia = (inicio - inicioSemanaIso(rodizio.ancora_semana_iso)) / semanaMs;
  const tamanho = rodizio.ciclos.length;
  const ciclo = rodizio.ciclos[((distancia % tamanho) + tamanho) % tamanho];
  if (!ciclo) throw new Error('O rodízio precisa de pelo menos um ciclo');
  return ciclo;
}

function formatoLocal(fuso: string) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: fuso, dateStyle: 'short' });
}

/** Semana ISO da data no fuso do cliente. `adiante` conta semanas à frente. */
export function semanaIso(data: Date, fuso: string, adiante = 0): string {
  const dia = new Date(formatoLocal(fuso).format(data) + 'T00:00:00Z');
  dia.setUTCDate(dia.getUTCDate() + 7 * adiante - (dia.getUTCDay() + 6) % 7);
  const ano = new Date(dia.getTime() + 3 * diaMs).getUTCFullYear();
  const numero = 1 + (dia.getTime() - segundaDaPrimeiraSemana(ano)) / semanaMs;
  return ano + '-W' + String(numero).padStart(2, '0');
}

export const proximaSemanaIso = (data: Date, fuso: string): string => semanaIso(data, fuso, 1);

/** Segunda a domingo, no formato 4/1 a 10/1. */
export function periodoDaSemana(semana: string): string {
  const inicio = inicioSemanaIso(semana);
  return [inicio, inicio + 6 * diaMs].map((instante) => {
    const dia = new Date(instante);
    return dia.getUTCDate() + '/' + (dia.getUTCMonth() + 1);
  }).join(' a ');
}

export function limitesDoMes(data: Date, fuso: string): { inicio: Date; fim: Date } {
  const formato = formatoLocal(fuso);
  const local = formato.format(data);
  const ano = Number(local.slice(0, 4));
  const mes = Number(local.slice(5, 7));

  // Encontra a virada do mês em UTC, inclusive nos fusos com mudança de horário.
  function primeiroInstante(mesIndex: number): Date {
    const meio = Date.UTC(ano, mesIndex, 1) / 1000;
    const referencia = new Date(meio * 1000).toISOString().slice(0, 10);
    let anterior = meio - 86_400;
    let posterior = meio + 86_400;
    while (posterior - anterior > 1) {
      const alvo = Math.floor((anterior + posterior) / 2);
      if (formato.format(new Date(alvo * 1000)) < referencia) anterior = alvo;
      else posterior = alvo;
    }
    return new Date(posterior * 1000);
  }

  return { inicio: primeiroInstante(mes - 1), fim: primeiroInstante(mes) };
}
