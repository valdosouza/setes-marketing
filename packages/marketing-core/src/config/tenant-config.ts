import { z } from 'zod';
import { diasDaSemana, inicioSemanaIso } from '../editorial/calendario.js';

const identifierSchema = z.string().trim().min(1);
export const palavraDirect = z.string().regex(/^[A-Z]{2,20}$/);
const formatSchema = z.enum(['reel', 'carrossel', 'story', 'trial_reel']);

const semanaIso = z.string().refine((semana) => {
  try {
    inicioSemanaIso(semana);
    return true;
  } catch {
    return false;
  }
}, 'Semana ISO inválida');
// Um tema aprovado por semana. Onde há tema, o ciclo dele vale no lugar do rodízio.
const temaSemanaSchema = z.object({
  semana: semanaIso, ciclo: identifierSchema, pilar: identifierSchema,
  tema: z.string().trim().min(1).max(200), gancho: z.string().trim().min(1).max(100),
  pilula: z.string().trim().min(1).max(200), conferir: z.string().trim().min(1).max(300).optional()
}).strict();

export const TenantConfigPersistidaSchema = z
  .object({
    schema_version: z.number().int().positive(),
    marca: z.object({
      nome: z.string().trim().min(1),
      descricao_curta: z.string(),
      site: z.string(),
      whatsapp_comercial: z.string(),
      instagram: z.string().optional()
    }),
    voz: z.object({ perfil_markdown: z.string().min(1) }),
    pilares: z.array(
      z.object({
        id: identifierSchema,
        nome: z.string().trim().min(1),
        peso_percentual: z.number().int().min(0).max(100),
        publicos: z.array(identifierSchema).default([])
      })
    ).min(1),
    publicos: z.array(
      z.object({ id: identifierSchema, nome: z.string().trim().min(1) })
    ).min(1),
    series: z.array(
      z.object({
        id: identifierSchema,
        nome: z.string().trim().min(1),
        pilar_id: identifierSchema,
        formato: formatSchema,
        /** Partes numeradas, com roteiro pronto. Uma só sai depois da anterior, e nenhuma ideia avulsa entra nela. */
        em_partes: z.boolean().optional()
      })
    ).min(1),
    rodizio: z.object({
      ancora_semana_iso: semanaIso,
      ciclos: z.array(
        z.object({
          rotulo: identifierSchema,
          nome: z.string().trim().min(1),
          pilares_foco: z.array(identifierSchema)
        })
      ).min(1)
    }),
    calendario: z.array(temaSemanaSchema).optional(),
    semana_padrao: z.array(
      z.object({
        dia: identifierSchema,
        formatos: z.array(formatSchema).min(1),
        papel: z.enum(['conhecimento', 'dor', 'produto', 'prova'])
      })
    ).min(1),
    palavras_chave: z.array(
      z.object({ palavra: identifierSchema, destino: z.string().trim().min(1) })
    ),
    arte: z.object({
      modelo: z.literal('setes'),
      palavras: z.array(z.object({ serie: identifierSchema, palavra: palavraDirect }))
    }).optional(),
    horarios: z.object({
      montar_semana: z.object({ dia: identifierSchema, hora: z.string().regex(/^\d{2}:\d{2}$/) }),
      publicacao: z.array(
        z.object({ dia: identifierSchema, hora: z.string().regex(/^\d{2}:\d{2}$/) })
      )
    }),
    // Assunto de cada dia. Sem isto, nada é agendado sozinho. A hora vem de horarios.publicacao.
    agenda: z.object({
      dias: z.array(z.object({ dia: identifierSchema, pilares: z.array(identifierSchema).min(1) })).min(1)
    }).optional(),
    limites: z.object({
      ideias_mes: z.number().int().positive().nullable(),
      posts_semana: z.number().int().positive().nullable()
    })
  })
  .superRefine((config, context) => {
    const ids = new Set<string>();
    for (const pillar of config.pilares) {
      if (ids.has(pillar.id)) {
        context.addIssue({ code: 'custom', path: ['pilares'], message: 'ids de pilares repetidos' });
      }
      ids.add(pillar.id);
    }

    const publicIds = new Set(config.publicos.map((item) => item.id));
    const pillarIds = new Set(config.pilares.map((item) => item.id));
    const seriesIds = new Set<string>();
    for (const series of config.series) {
      if (seriesIds.has(series.id)) {
        context.addIssue({ code: 'custom', path: ['series'], message: 'ids de séries repetidos' });
      }
      seriesIds.add(series.id);
      if (!pillarIds.has(series.pilar_id)) {
        context.addIssue({ code: 'custom', path: ['series'], message: 'série aponta para pilar inexistente' });
      }
    }

    const totalWeight = config.pilares.reduce((total, item) => total + item.peso_percentual, 0);
    if (totalWeight !== 100) {
      context.addIssue({ code: 'custom', path: ['pilares'], message: 'pesos dos pilares devem somar 100%' });
    }

    for (const pillar of config.pilares) {
      for (const audience of pillar.publicos) {
        if (!publicIds.has(audience)) {
          context.addIssue({ code: 'custom', path: ['pilares'], message: 'pilar aponta para público inexistente' });
        }
      }
    }

    for (const cycle of config.rodizio.ciclos) {
      for (const pillar of cycle.pilares_foco) {
        if (!pillarIds.has(pillar)) {
          context.addIssue({ code: 'custom', path: ['rodizio'], message: 'ciclo aponta para pilar inexistente' });
        }
      }
    }
  });

export const TenantConfigSchema = TenantConfigPersistidaSchema.superRefine((config, ctx) => {
  const checar = (campo: string, valores: string[], maximo: number, unicos = false) => {
    if (valores.some((valor) => valor.length > maximo)) {
      ctx.addIssue({ code: 'custom', path: [campo], message: `Identificador com mais de ${maximo} caracteres` });
    }
    if (unicos && new Set(valores).size !== valores.length) {
      ctx.addIssue({ code: 'custom', path: [campo], message: 'Identificadores repetidos' });
    }
  };
  checar('pilares', config.pilares.map(({ id }) => id), 30);
  checar('publicos', config.publicos.map(({ id }) => id), 30, true);
  checar('series', config.series.map(({ id }) => id), 60);
  checar('rodizio', config.rodizio.ciclos.map(({ rotulo }) => rotulo), 10, true);
  checar('semana_padrao', config.semana_padrao.map(({ dia }) => dia), 10);
  checar('palavras_chave', config.palavras_chave.map(({ palavra }) => palavra), 20, true);
  const palavrasDaArte = config.arte?.palavras ?? [];
  checar('arte', palavrasDaArte.map(({ serie }) => serie), 60, true);
  if (palavrasDaArte.some(({ serie, palavra }) => !config.series.some(({ id }) => id === serie) ||
      !config.palavras_chave.some((item) => item.palavra === palavra))) {
    ctx.addIssue({ code: 'custom', path: ['arte'], message: 'Série ou palavra da arte fora do plano editorial' });
  }
  const calendario = config.calendario ?? [];
  checar('calendario', calendario.map(({ semana }) => semana), 8, true);
  if (calendario.some(({ ciclo, pilar }) => !config.pilares.some(({ id }) => id === pilar) ||
      !config.rodizio.ciclos.some(({ rotulo }) => rotulo === ciclo))) {
    ctx.addIssue({ code: 'custom', path: ['calendario'], message: 'Pilar ou ciclo do calendário fora do plano editorial' });
  }
  const horarios = [config.horarios.montar_semana, ...config.horarios.publicacao];
  if (horarios.some(({ hora }) => !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hora))) {
    ctx.addIssue({ code: 'custom', path: ['horarios'], message: 'Informe um horário entre 00:00 e 23:59' });
  }
  if (config.agenda) {
    const { dias } = config.agenda;
    checar('agenda', dias.map(({ dia }) => dia), 10, true);
    if (!diasDaSemana.includes(config.horarios.montar_semana.dia) || dias.some(({ dia, pilares }) => !diasDaSemana.includes(dia) ||
        !config.horarios.publicacao.some((item) => item.dia === dia) ||
        pilares.some((pilar) => !config.pilares.some(({ id }) => id === pilar)))) {
      ctx.addIssue({ code: 'custom', path: ['agenda'], message: 'Dia sem horário ou pilar da agenda fora do plano editorial' });
    }
  }
});

export function erroClassificacao(
  config: TenantConfig, dados: { pilar?: string | null; publico?: string | null; serie?: string | null }
): string | undefined {
  if (dados.pilar && !config.pilares.some(({ id }) => id === dados.pilar)) return 'Pilar fora do plano editorial';
  if (dados.publico && !config.publicos.some(({ id }) => id === dados.publico)) return 'Público fora do plano editorial';
  if (!dados.serie) return undefined;
  const serie = config.series.find(({ id }) => id === dados.serie);
  if (!serie) return 'Série fora do plano editorial';
  if (serie.pilar_id !== dados.pilar) return 'A série precisa pertencer ao pilar';
  return undefined;
}
export type TenantConfig = z.infer<typeof TenantConfigSchema>;
