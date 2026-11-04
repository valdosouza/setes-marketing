import { z } from 'zod';

/**
 * Configuração de um tenant (D-M14). Tudo que é "da Setes" mora aqui como dado;
 * nenhum valor de cliente fica fixo no código.
 * Mudança de formato → incrementar CONFIG_SCHEMA_VERSION e escrever a migração do JSON.
 */
export const CONFIG_SCHEMA_VERSION = 1;

export const Formato = z.enum(['reel', 'carrossel', 'story', 'trial_reel']);
export type Formato = z.infer<typeof Formato>;

export const DiaSemana = z.enum(['segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado', 'domingo']);
export type DiaSemana = z.infer<typeof DiaSemana>;

export const PapelNaSemana = z.enum(['conhecimento', 'dor', 'produto', 'prova', 'teste']);

const Slug = z
  .string()
  .regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/, 'use minúsculas, números e _ (ex.: reforma_fiscal)');

const Hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'hora no formato HH:MM');

const SemanaIso = z.string().regex(/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/, 'semana ISO no formato 2026-W44');

export const TenantConfigSchema = z
  .object({
    schema_version: z.literal(CONFIG_SCHEMA_VERSION),
    marca: z.object({
      nome: z.string().min(1),
      descricao_curta: z.string().min(1).max(300),
      site: z.url().optional(),
      whatsapp_comercial: z.string().min(8).optional(),
      instagram: z.string().regex(/^@[\w.]+$/).optional(),
    }),
    voz: z.object({
      perfil_markdown: z.string().min(50, 'o perfil de voz precisa descrever a marca'),
    }),
    pilares: z
      .array(
        z.object({
          id: Slug,
          nome: z.string().min(1),
          peso_percentual: z.number().int().min(0).max(100),
          publicos: z.array(Slug).default([]),
        }),
      )
      .min(1),
    publicos: z.array(z.object({ id: Slug, nome: z.string().min(1) })).min(1),
    series: z
      .array(
        z.object({
          id: Slug,
          nome: z.string().min(1),
          pilar_id: Slug,
          formato: Formato,
        }),
      )
      .min(1),
    rodizio: z.object({
      ancora_semana_iso: SemanaIso,
      ciclos: z
        .array(
          z.object({
            rotulo: z.string().min(1).max(10),
            nome: z.string().min(1),
            pilares_foco: z.array(Slug).min(1),
          }),
        )
        .min(1),
    }),
    semana_padrao: z
      .array(
        z.object({
          dia: DiaSemana,
          // Mais de um formato = o motor escolhe conforme a pauta (ex.: sexta "carrossel ou reel").
          formatos: z.array(Formato).min(1),
          papel: PapelNaSemana,
        }),
      )
      .min(1),
    palavras_chave: z
      .array(
        z.object({
          palavra: z.string().regex(/^[A-Z0-9]{2,20}$/, 'palavra-chave em MAIÚSCULAS, 2 a 20 caracteres'),
          destino: z.string().min(1),
        }),
      )
      .default([]),
    horarios: z.object({
      montar_semana: z.object({ dia: DiaSemana, hora: Hora }),
      publicacao: z.array(z.object({ dia: DiaSemana, hora: Hora })).default([]),
    }),
    // null = sem limite (plano interno da Setes).
    limites: z.object({
      ideias_mes: z.number().int().positive().nullable(),
      posts_semana: z.number().int().positive().nullable(),
    }),
  })
  .superRefine((cfg, ctx) => {
    const dup = (values: string[], path: string) => {
      const seen = new Set<string>();
      for (const v of values) {
        if (seen.has(v)) ctx.addIssue({ code: 'custom', path: [path], message: `id repetido: ${v}` });
        seen.add(v);
      }
    };
    dup(cfg.pilares.map((p) => p.id), 'pilares');
    dup(cfg.publicos.map((p) => p.id), 'publicos');
    dup(cfg.series.map((s) => s.id), 'series');
    dup(cfg.rodizio.ciclos.map((c) => c.rotulo), 'rodizio');
    dup(cfg.palavras_chave.map((p) => p.palavra), 'palavras_chave');

    const soma = cfg.pilares.reduce((acc, p) => acc + p.peso_percentual, 0);
    if (soma !== 100) {
      ctx.addIssue({ code: 'custom', path: ['pilares'], message: `os pesos dos pilares somam ${soma}%, devem somar 100%` });
    }

    const pilarIds = new Set(cfg.pilares.map((p) => p.id));
    const publicoIds = new Set(cfg.publicos.map((p) => p.id));

    cfg.pilares.forEach((p, i) =>
      p.publicos.forEach((pub) => {
        if (!publicoIds.has(pub)) {
          ctx.addIssue({ code: 'custom', path: ['pilares', i, 'publicos'], message: `público inexistente: ${pub}` });
        }
      }),
    );
    cfg.series.forEach((s, i) => {
      if (!pilarIds.has(s.pilar_id)) {
        ctx.addIssue({ code: 'custom', path: ['series', i, 'pilar_id'], message: `pilar inexistente: ${s.pilar_id}` });
      }
    });
    cfg.rodizio.ciclos.forEach((c, i) =>
      c.pilares_foco.forEach((pid) => {
        if (!pilarIds.has(pid)) {
          ctx.addIssue({ code: 'custom', path: ['rodizio', 'ciclos', i, 'pilares_foco'], message: `pilar inexistente: ${pid}` });
        }
      }),
    );
  });

export type TenantConfig = z.infer<typeof TenantConfigSchema>;

export class TenantConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Configuração do tenant inválida:\n  - ${issues.join('\n  - ')}`);
    this.name = 'TenantConfigError';
  }
}

export function parseTenantConfig(input: unknown): TenantConfig {
  const r = TenantConfigSchema.safeParse(input);
  if (!r.success) {
    throw new TenantConfigError(
      r.error.issues.map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`),
    );
  }
  return r.data;
}
