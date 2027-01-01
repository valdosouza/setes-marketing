import type { RowDataPacket } from 'mysql2/promise';
import type { VínculoCanal } from '../captura/canal.js';
import { lerConfigAtiva, type ConfigAtiva } from '../config/service.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, TenantScopedRepository } from '../db/scoped.js';
import type { TenantContext } from '../tenant/context.js';
import { cicloDaSemana, periodoDaSemana } from './calendario.js';
import { enfileirarCarrossel, lerVersaoDaArte, podeDecidir, serieDaArte } from './carrossel.js';
import { lerIdeia, mudarIdeia, type Ideia } from './ideias.js';
import { enfileirarPublicacao } from './publicacao.js';
import { gravarDecisao } from './uso.js';
import {
  descreverQuando, horaDeMontar, marcarSaida, postMarcadoDaIdeia, postsNaHora, semanasAdiante, soltarPost, vagasDaSemana, type Vaga
} from './vaga.js';

export type TarefaAgenda =
  | { tipo: 'avisar_agenda'; tenant_id: number; semana: string; revisao: number }
  | { tipo: 'encerrar_post'; tenant_id: number; id: number; revisao: number };

const hora = 3_600_000;
/** Menos que isso não dá tempo de gerar a arte e de alguém aprovar. */
const antecedencia = 2 * hora;
/** Se o serviço ficou fora do ar, o post ainda sai dentro deste prazo. Depois, o aprovador decide. */
const tolerancia = 3 * hora;
const semanasDaFila = 4;

type PostDaVaga = { id: number; ideia: number | null; status: string; resumo: string; arte: string | null };
const chave = (semana: string, dia: string) => semana + ' ' + dia;

async function postsDasSemanas(db: TenantScopedRepository, semanas: string[]) {
  const [rows] = await db.execute<(RowDataPacket & PostDaVaga & { week: string; day: string })[]>(
    `SELECT x.*, (SELECT c.status FROM tb_idea_carousel c WHERE c.tb_tenant_id = :tb_tenant_id AND c.tb_idea_id = x.ideia
          AND c.deleted = 'N' ORDER BY c.version DESC LIMIT 1) AS arte
      FROM (SELECT p.id, p.week, p.day, p.status, p.theme AS resumo,
          (SELECT MIN(pi.tb_idea_id) FROM tb_post_has_idea pi WHERE pi.tb_tenant_id = p.tb_tenant_id AND pi.tb_post_id = p.id
            AND pi.deleted = 'N') AS ideia
        FROM tb_post p WHERE p.tb_tenant_id = :tb_tenant_id AND p.week >= :primeira AND p.week <= :ultima
          AND p.status <> 'descartado' AND p.deleted = 'N') x ORDER BY x.id`,
    { primeira: semanas[0] ?? '', ultima: semanas.at(-1) ?? '' }
  );
  return rows;
}

/** Próxima ideia para a vaga: urgente, depois a que Valdo mandou pelo Telegram, depois a mais antiga. */
async function proximaIdeia(db: TenantScopedRepository, { config }: ConfigAtiva, pilares: string[]): Promise<Ideia | undefined> {
  for (const pilar of pilares) {
    if (!serieDaArte(config, { pillar: pilar, suggested_series: null })) continue;
    const [rows] = await db.execute<(RowDataPacket & { id: number })[]>(
      `SELECT i.id FROM tb_idea i WHERE i.tb_tenant_id = :tb_tenant_id AND i.status = 'classificada' AND i.pillar = :pilar
          AND i.type <> 'imagem' AND i.deleted = 'N'
          AND NOT EXISTS (SELECT 1 FROM tb_idea_carousel c WHERE c.tb_tenant_id = i.tb_tenant_id AND c.tb_idea_id = i.id)
          AND NOT EXISTS (SELECT 1 FROM tb_idea_proposal o WHERE o.tb_tenant_id = i.tb_tenant_id AND o.tb_idea_id = i.id)
        ORDER BY i.urgent DESC, i.origin = 'telegram' DESC, i.created_at, i.id LIMIT 1`, { pilar }
    );
    if (rows[0]) return lerIdeia(db, rows[0].id);
  }
  return undefined;
}

async function criarPost(
  db: TenantScopedRepository, { config }: ConfigAtiva, vaga: Vaga, ideia: Ideia
): Promise<number> {
  const serie = serieDaArte(config, { pillar: ideia.pilar, suggested_series: ideia.serie });
  if (!serie) throw new Error('Ideia sem série de carrossel');
  const id = await db.nextId('tb_post');
  const tema = (ideia.resumo ?? ideia.texto ?? ideia.transcricao ?? 'Ideia #' + ideia.id).replace(/\s+/g, ' ').slice(0, 200);
  await db.execute(
    `INSERT INTO tb_post (tb_tenant_id, id, week, day, format, series, theme, status, scheduled_at, created_at, updated_at)
      VALUES (:tb_tenant_id, :id, :semana, :dia, 'carrossel', :serie, :tema, 'aguardando_aprovacao', :quando,
              UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
    { id, semana: vaga.semana, dia: vaga.dia, serie: serie.serie_id, tema, quando: vaga.quando }
  );
  await mudarIdeia(db, ideia, 'em_pauta');
  await db.execute(
    `INSERT INTO tb_post_has_idea (tb_tenant_id, tb_post_id, tb_idea_id, created_at, updated_at)
      VALUES (:tb_tenant_id, :id, :ideia, UTC_TIMESTAMP(), UTC_TIMESTAMP())`, { id, ideia: ideia.id }
  );
  await gravarDecisao(db, { job: 'agendar_post', entidade: 'post', entidade_id: id,
    dados: { semana: vaga.semana, dia: vaga.dia, ideia_id: ideia.id } });
  return id;
}

/** Vagas livres das semanas que já podem ser montadas, respeitando o limite semanal do cliente. */
async function vagasLivres(db: TenantScopedRepository, ativa: ConfigAtiva, semanas: string[], agora: Date): Promise<Vaga[]> {
  const posts = await postsDasSemanas(db, semanas);
  const ocupadas = new Set(posts.map(({ week, day }) => chave(week, day)));
  const limite = ativa.config.limites.posts_semana ?? Infinity;
  return semanas.flatMap((semana) => {
    const usadas = posts.filter(({ week }) => week === semana).length;
    return vagasDaSemana(ativa.config, semana, ativa.fuso)
      .filter(({ dia, quando }) => !ocupadas.has(chave(semana, dia)) && quando.getTime() > agora.getTime() + antecedencia)
      .slice(0, Math.max(0, limite - usadas));
  });
}

function situacao({ status, arte }: PostDaVaga): string {
  if (status === 'agendado') return 'aprovado';
  if (status === 'publicado') return 'publicado';
  if (status === 'falhou') return 'não saiu';
  if (status !== 'aguardando_aprovacao') return status;
  if (arte === 'falhou') return 'a arte falhou, use /gerar';
  return arte === 'enviada' || arte === 'pronta' ? 'espera sua aprovação' : 'arte em preparo';
}

export class AgendaService {
  constructor(private readonly pool: MarketingPool, private readonly relogio: () => Date = () => new Date()) {}

  /** Uma rodada: preenche os dias vagos, libera o que chegou na hora e devolve os avisos a mandar. */
  async rodar(context: TenantContext, agora = this.relogio()): Promise<TarefaAgenda[]> {
    const db = new TenantScopedRepository(this.pool, context);
    const ativa = await lerConfigAtiva(db);
    const tarefas: TarefaAgenda[] = [];
    if (ativa.config.agenda) {
      const montar = semanasAdiante(agora, ativa.fuso, 2).filter((semana) => horaDeMontar(ativa.config, semana, ativa.fuso) <= agora);
      for (const { pilares } of await vagasLivres(db, ativa, montar, agora)) {
        if (!(await proximaIdeia(db, ativa, pilares))) continue;
        await this.preencher(context, montar, agora);
        break;
      }
      for (const semana of montar) {
        const restam = vagasDaSemana(ativa.config, semana, ativa.fuso).some(({ quando }) => quando > agora);
        if (restam && !(await this.avisada(db, semana))) {
          tarefas.push({ tipo: 'avisar_agenda', tenant_id: context.tenantId, semana, revisao: 1 });
        }
      }
    }
    for (const post of await postsNaHora(db, agora)) {
      if (post.status === 'agendado' && agora.getTime() - post.quando.getTime() <= tolerancia) await this.liberar(context, post.ideia, agora);
      else tarefas.push({ tipo: 'encerrar_post', tenant_id: context.tenantId, id: post.id, revisao: post.versao });
    }
    return tarefas;
  }

  private preencher(context: TenantContext, semanas: string[], agora: Date): Promise<void> {
    return inTenantTransaction(this.pool, context, async (db) => {
      const ativa = await lerConfigAtiva(db);
      for (const vaga of await vagasLivres(db, ativa, semanas, agora)) {
        const ideia = await proximaIdeia(db, ativa, vaga.pilares);
        if (!ideia) continue;
        await criarPost(db, ativa, vaga, ideia);
        await enfileirarCarrossel(db, ideia.id, ativa.config);
      }
    });
  }

  private liberar(context: TenantContext, ideia: number, agora: Date): Promise<void> {
    return inTenantTransaction(this.pool, context, async (db) => {
      const post = await postMarcadoDaIdeia(db, ideia);
      if (post?.status === 'agendado' && post.quando <= agora) await enfileirarPublicacao(db, ideia);
    });
  }

  private async avisada(db: TenantScopedRepository, semana: string): Promise<boolean> {
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT week FROM tb_week WHERE tb_tenant_id = :tb_tenant_id AND week = :semana AND agenda_notified_at IS NOT NULL
        AND deleted = 'N'`, { semana }
    );
    return rows.length === 1;
  }

  /** Texto do aviso da semana montada, ou nada se ele já foi dado. */
  async aviso(context: TenantContext, semana: string): Promise<string | undefined> {
    const db = new TenantScopedRepository(this.pool, context);
    if (await this.avisada(db, semana)) return undefined;
    const ativa = await lerConfigAtiva(db);
    if (!ativa.config.agenda) return undefined;
    return 'Semana de ' + periodoDaSemana(semana) + ' montada.\n' + await this.linhas(db, ativa, semana) +
      '\n\nAs artes chegam em seguida. Só sai no dia o que você aprovar. Para ver de novo, mande /agenda.';
  }

  async confirmarAviso(context: TenantContext, semana: string): Promise<void> {
    await inTenantTransaction(this.pool, context, async (db) => {
      const ciclo = cicloDaSemana((await lerConfigAtiva(db)).config, semana).rotulo;
      await db.execute(
        `INSERT INTO tb_week (tb_tenant_id, week, cycle, agenda_notified_at, created_at, updated_at)
          VALUES (:tb_tenant_id, :semana, :ciclo, UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP())
          ON DUPLICATE KEY UPDATE agenda_notified_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP()`, { semana, ciclo }
      );
    });
  }

  private async linhas(db: TenantScopedRepository, { config, fuso }: ConfigAtiva, semana: string): Promise<string> {
    const ocupadas = new Map((await postsDasSemanas(db, [semana])).map((post) => [chave(post.week, post.day), post]));
    const nome = (id: string) => config.pilares.find((pilar) => pilar.id === id)?.nome ?? id;
    return vagasDaSemana(config, semana, fuso).map(({ dia, quando, pilares }) => {
      const post = ocupadas.get(chave(semana, dia));
      return '\n' + descreverQuando(quando, fuso) + '\n' + (post
        ? (post.ideia ? '#' + post.ideia + ' · ' : '') + post.resumo + ' (' + situacao(post) + ')'
        : 'Sem ideia de ' + pilares.map(nome).join(' ou ') + '.');
    }).join('\n');
  }

  /** Resposta do /agenda: esta semana, se ainda houver dia, e a próxima. */
  async mostrar(context: TenantContext, agora = this.relogio()): Promise<string> {
    const db = new TenantScopedRepository(this.pool, context);
    const ativa = await lerConfigAtiva(db);
    if (!ativa.config.agenda) return 'A agenda não está ligada para este cliente.';
    const blocos: string[] = [];
    for (const semana of semanasAdiante(agora, ativa.fuso, 2)) {
      if (!vagasDaSemana(ativa.config, semana, ativa.fuso).some(({ quando }) => quando > agora)) continue;
      const montagem = horaDeMontar(ativa.config, semana, ativa.fuso);
      blocos.push('Semana de ' + periodoDaSemana(semana) + (montagem > agora
        ? '\nVou montar na ' + descreverQuando(montagem, ativa.fuso) + '.' : '\n' + await this.linhas(db, ativa, semana)));
    }
    return blocos.join('\n\n') + '\n\nPara tirar um post da agenda, mande /tirar ID.';
  }

  /** Próximo dia livre para a ideia, por extenso. Nada quando ela já está na agenda ou não há vaga. */
  async diaLivre(context: TenantContext, ideiaId: number, agora = this.relogio()): Promise<string | undefined> {
    const db = new TenantScopedRepository(this.pool, context);
    if (await postMarcadoDaIdeia(db, ideiaId)) return undefined;
    const vaga = await this.vagaDaIdeia(db, ideiaId, agora);
    return vaga && descreverQuando(vaga.quando, (await lerConfigAtiva(db)).fuso);
  }

  private async vagaDaIdeia(db: TenantScopedRepository, ideiaId: number, agora: Date): Promise<Vaga | undefined> {
    const ativa = await lerConfigAtiva(db);
    const { pilar } = await lerIdeia(db, ideiaId);
    if (!ativa.config.agenda || !pilar) return undefined;
    return (await vagasLivres(db, ativa, semanasAdiante(agora, ativa.fuso, semanasDaFila), agora))
      .find(({ pilares }) => pilares.includes(pilar));
  }

  /** O aprovador põe uma arte já aprovada no próximo dia livre do assunto. */
  agendar(vinculo: VínculoCanal, ref: { id: number; revisao: number }, agora = this.relogio()): Promise<{ mensagem: string; retirar: boolean }> {
    return inTenantTransaction(this.pool, vinculo.context, async (db) => {
      if (!(await podeDecidir(db, vinculo))) return { mensagem: 'Só um aprovador pode agendar.', retirar: false };
      const ativa = await lerConfigAtiva(db);
      const { fuso } = ativa;
      const marcado = await postMarcadoDaIdeia(db, ref.id);
      if (marcado) return { mensagem: 'Já está na agenda: ' + descreverQuando(marcado.quando, fuso) + '.', retirar: true };
      const arte = await lerVersaoDaArte(db, ref.id);
      if (arte?.version !== ref.revisao || arte.status !== 'aprovada') return { mensagem: 'Esta versão não está aprovada.', retirar: true };
      const ideia = await lerIdeia(db, ref.id);
      if (ideia.status !== 'classificada') return { mensagem: 'Esta ideia já foi usada ou está em outra pauta.', retirar: true };
      const [pedidos] = await db.execute<RowDataPacket[]>(
        `SELECT status FROM tb_idea_carousel_publication WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_carousel_idea_id = :id
          AND deleted = 'N'`, { id: ref.id }
      );
      // Um envio anterior em dúvida precisa ser conferido pelo botão Publicar agora.
      if (pedidos.length) return { mensagem: 'A publicação desta arte já foi pedida.', retirar: false };
      const vaga = await this.vagaDaIdeia(db, ref.id, agora);
      if (!vaga) return { mensagem: 'Não há dia livre para este assunto nas próximas semanas.', retirar: false };
      await criarPost(db, ativa, vaga, ideia);
      const post = await postMarcadoDaIdeia(db, ref.id);
      if (!post) throw new Error('Post da agenda não encontrado');
      await marcarSaida(db, post, ref.revisao);
      return { mensagem: 'Agendado. Sai ' + descreverQuando(vaga.quando, fuso) + '.', retirar: true };
    });
  }

  tirar(vinculo: VínculoCanal, ideiaId: number): Promise<string> {
    return inTenantTransaction(this.pool, vinculo.context, async (db) => {
      if (!(await podeDecidir(db, vinculo))) return 'Só um aprovador pode mudar a agenda.';
      const post = await postMarcadoDaIdeia(db, ideiaId);
      if (!post) return 'A ideia #' + ideiaId + ' não está na agenda.';
      const [saindo] = await db.execute<RowDataPacket[]>(
        `SELECT status FROM tb_idea_carousel_publication WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_carousel_idea_id = :id
          AND status = 'pendente' AND deleted = 'N'`, { id: ideiaId }
      );
      if (saindo.length) return 'A publicação da ideia #' + ideiaId + ' já começou.';
      await soltarPost(db, post);
      await gravarDecisao(db, { job: 'tirar_da_agenda', entidade: 'post', entidade_id: post.id,
        dados: { ideia_id: ideiaId, vinculo_id: vinculo.id } });
      return 'Tirei a ideia #' + ideiaId + ' da agenda. Se houver outra ideia do assunto, ela entra no lugar.';
    });
  }

  /** O que dizer de um post cuja hora passou. Nada, se ele já teve desfecho. */
  async passou(context: TenantContext, postId: number, agora = this.relogio()) {
    const db = new TenantScopedRepository(this.pool, context);
    const post = (await postsNaHora(db, agora)).find(({ id }) => id === postId);
    if (!post) return undefined;
    const quando = descreverQuando(post.quando, (await lerConfigAtiva(db)).fuso);
    const arte = await lerVersaoDaArte(db, post.ideia);
    if (post.status === 'agendado') {
      return { texto: 'O post da ideia #' + post.ideia + ' devia ter saído ' + quando +
        ', mas o serviço estava fora do ar. Quer publicar agora?', ideia: post.ideia, versao: arte?.version };
    }
    return { texto: 'O post de ' + quando + ' não saiu, porque a arte da ideia #' + post.ideia +
      (arte?.status === 'enviada' ? ' não foi aprovada a tempo. Se aprovar agora, você escolhe quando publicar.' : ' não ficou pronta.'),
      ideia: post.ideia };
  }

  /** Dá o desfecho depois do aviso. */
  async encerrar(context: TenantContext, postId: number, agora = this.relogio()): Promise<void> {
    await inTenantTransaction(this.pool, context, async (db) => {
      const post = (await postsNaHora(db, agora)).find(({ id }) => id === postId);
      if (!post) return;
      if (post.status === 'aguardando_aprovacao') return soltarPost(db, post);
      await db.execute(
        `UPDATE tb_post SET status = 'falhou', updated_at = UTC_TIMESTAMP()
          WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND status = 'agendado' AND deleted = 'N'`, { id: postId }
      );
    });
  }
}
