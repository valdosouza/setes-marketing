import { z } from 'zod';
import type { VínculoCanal } from '../captura/canal.js';
import { lerConfigAtiva } from '../config/service.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, TenantScopedRepository } from '../db/scoped.js';
import type { TenantContext } from '../tenant/context.js';
import { conferirDestaque, legendaConvida, podeDecidir, serieDaArte, textoCarrosselSchema } from './carrossel.js';
import { concluido, espera, lerEpisodios, type Episodio } from './episodio.js';
import { lerIdeia, mudarIdeia } from './ideias.js';
import { gravarDecisao } from './uso.js';
import { descreverQuando } from './vaga.js';

const roteiro = z.unknown().superRefine((valor, ctx) => {
  const lido = textoCarrosselSchema.safeParse(valor);
  if (!lido.success) for (const issue of lido.error.issues) ctx.addIssue(issue);
  // O texto escrito à mão não passa pelo conserto automático que a resposta da IA recebe.
  else if (!conferirDestaque(valor as { gancho: string; destaque: string })) {
    ctx.addIssue({ code: 'custom', path: ['destaque'], message: 'O destaque precisa estar no gancho' });
  }
}).transform((valor) => textoCarrosselSchema.parse(valor));

export const SerieEmPartesSchema = z.object({
  serie: z.string().trim().min(1).max(60), publico: z.string().trim().min(1).max(30),
  partes: z.array(z.object({
    rotulo: z.string().trim().min(1).max(40),
    resumo: z.string().trim().min(1).max(140),
    /** Os fatos que sustentam a parte. É o que a IA lê se Valdo pedir um ajuste. */
    fatos: z.string().trim().min(1).max(4000),
    roteiro
  }).strict()).min(1).max(200)
}).strict();

export class SerieService {
  constructor(private readonly pool: MarketingPool) {}

  /** Grava as partes na ordem do arquivo. Repetir atualiza só as que ainda não têm arte. */
  async carregar(context: TenantContext, input: unknown): Promise<{ novas: number; atualizadas: number; mantidas: number }> {
    const { serie, publico, partes } = SerieEmPartesSchema.parse(input);
    return inTenantTransaction(this.pool, context, async (db) => {
      const { config } = await lerConfigAtiva(db);
      const plano = config.series.find(({ id, em_partes }) => id === serie && em_partes);
      const base = plano && serieDaArte(config, { pillar: plano.pilar_id, suggested_series: serie });
      if (!plano || base?.serie_id !== serie) throw new Error('A série não está no plano editorial como série em partes');
      if (!config.publicos.some(({ id }) => id === publico)) throw new Error('Público fora do plano editorial');
      const atuais = await lerEpisodios(db, serie);
      if (atuais.length > partes.length) throw new Error('O arquivo tem menos partes do que a série já gravada');
      const total = { novas: 0, atualizadas: 0, mantidas: 0 };
      for (const [n, parte] of partes.entries()) {
        if (!legendaConvida(parte.roteiro.legenda, base.palavra)) {
          throw new Error('A legenda da parte "' + parte.rotulo + '" precisa convidar para mandar ' + base.palavra + ' no direct');
        }
        const atual = atuais[n];
        if (atual && (atual.arte !== null || atual.estado !== 'classificada')) {
          total.mantidas += 1;
          continue;
        }
        const ideia = atual?.ideia ?? await db.nextId('tb_idea');
        const dados = { ideia, fatos: parte.fatos, resumo: parte.resumo, publico, pilar: plano.pilar_id };
        const trecho = { ideia, rotulo: parte.rotulo, roteiro: JSON.stringify(parte.roteiro) };
        if (atual) {
          await db.execute(
            `UPDATE tb_idea SET content = :fatos, summary = :resumo, audience = :publico, pillar = :pilar, updated_at = UTC_TIMESTAMP()
              WHERE tb_tenant_id = :tb_tenant_id AND id = :ideia`, dados
          );
          await db.execute(
            `UPDATE tb_idea_episode SET label = :rotulo, script_json = :roteiro, updated_at = UTC_TIMESTAMP()
              WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = :ideia`, trecho
          );
          total.atualizadas += 1;
          continue;
        }
        await db.execute(
          `INSERT INTO tb_idea (tb_tenant_id, id, origin, type, content, summary, pillar, audience, suggested_series, status, created_at, updated_at)
            VALUES (:tb_tenant_id, :ideia, 'manual', 'texto', :fatos, :resumo, :pilar, :publico, :serie, 'classificada',
              UTC_TIMESTAMP(), UTC_TIMESTAMP())`, { ...dados, serie }
        );
        await db.execute(
          `INSERT INTO tb_idea_episode (tb_tenant_id, tb_idea_id, series, position, label, script_json, created_at, updated_at)
            VALUES (:tb_tenant_id, :ideia, :serie, :posicao, :rotulo, :roteiro, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
          { ...trecho, serie, posicao: n + 1 }
        );
        total.novas += 1;
      }
      await gravarDecisao(db, { job: 'carregar_serie', entidade: 'serie', dados: { serie, ...total } });
      return total;
    });
  }

  /** Resposta do /serie: o andamento de cada série em partes. */
  async mostrar(context: TenantContext): Promise<string> {
    const db = new TenantScopedRepository(this.pool, context);
    const { config, fuso } = await lerConfigAtiva(db);
    const blocos: string[] = [];
    for (const { id, nome } of config.series.filter(({ em_partes }) => em_partes)) {
      const partes = await lerEpisodios(db, id);
      if (!partes.length) continue;
      const faltam = partes.filter((parte) => !concluido(parte));
      const noAr = partes.filter(({ estado }) => estado === 'usada').length;
      const linha = (parte: Episodio) => '#' + parte.ideia + ' · ' + (parte.resumo ?? parte.rotulo) + '\n' +
        (parte.quando ? 'Marcada para ' + descreverQuando(parte.quando, fuso) + (parte.arte === 'aprovada' ? ', aprovada.' : ', espera sua aprovação.')
          : espera(parte) ? 'A série espera aqui: esta parte ' + espera(parte) + '.' : 'Entra no próximo dia livre.');
      blocos.push(nome + ': ' + noAr + ' de ' + partes.length + ' partes no ar.' +
        (faltam.length ? '\n\n' + faltam.slice(0, 3).map(linha).join('\n\n') : ' Série concluída.'));
    }
    return blocos.join('\n\n') || 'Nenhuma série em partes foi carregada.';
  }

  /** Solta a parte em que a série parou por decisão ou falha. Ela volta ao próximo dia livre. */
  continuar(vinculo: VínculoCanal): Promise<string> {
    return inTenantTransaction(this.pool, vinculo.context, async (db) => {
      if (!(await podeDecidir(db, vinculo))) return 'Só um aprovador pode retomar a série.';
      const { config } = await lerConfigAtiva(db);
      for (const { id } of config.series.filter(({ em_partes }) => em_partes)) {
        const parada = (await lerEpisodios(db, id)).find((parte) => !concluido(parte) && !parte.quando);
        if (!parada || !(parada.retido || parada.estado === 'em_pauta')) continue;
        await db.execute(
          `UPDATE tb_idea_episode SET held = 'N', updated_at = UTC_TIMESTAMP()
            WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = :ideia`, { ideia: parada.ideia }
        );
        if (parada.estado === 'em_pauta') {
          const [saindo] = await db.execute<import('mysql2').RowDataPacket[]>(
            `SELECT status FROM tb_idea_carousel_publication WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_carousel_idea_id = :ideia
              AND status = 'pendente' AND deleted = 'N'`, { ideia: parada.ideia }
          );
          if (saindo.length) return 'A publicação da ideia #' + parada.ideia + ' está em andamento.';
          await db.execute(
            `UPDATE tb_post p JOIN tb_post_has_idea pi ON pi.tb_tenant_id = p.tb_tenant_id AND pi.tb_post_id = p.id
              SET p.status = 'descartado', p.updated_at = UTC_TIMESTAMP()
              WHERE p.tb_tenant_id = :tb_tenant_id AND pi.tb_idea_id = :ideia AND p.status = 'falhou'`, { ideia: parada.ideia }
          );
          await mudarIdeia(db, await lerIdeia(db, parada.ideia), 'classificada');
        }
        await gravarDecisao(db, { job: 'continuar_serie', entidade: 'ideia', entidade_id: parada.ideia,
          dados: { serie: id, vinculo_id: vinculo.id } });
        return 'A série continua. A ideia #' + parada.ideia + ' entra no próximo dia livre.';
      }
      return 'Nenhuma série está parada. Mande /serie para ver o andamento.';
    });
  }
}
