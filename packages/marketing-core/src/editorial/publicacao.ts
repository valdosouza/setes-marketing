import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { VínculoCanal } from '../captura/canal.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, TenantScopedRepository } from '../db/scoped.js';
import { instagramLigado } from '../tenant/conexao.js';
import type { TenantContext } from '../tenant/context.js';
import { fonte, hashFonte, lerVersaoDaArte, podeDecidir, type ImagensCarrossel } from './carrossel.js';
import { parteAnterior } from './episodio.js';
import { gravarDecisao } from './uso.js';

export type TarefaPublicacao = { tipo: 'publicar_arte'; tenant_id: number; id: number; revisao: number; tentativa: number };
export type MotivoFalha = 'autorizacao' | 'limite' | 'imagem' | 'ideia' | 'configuracao' | 'instagram';
export type PedidoPublicacao = {
  /** Envio já preparado numa tentativa anterior. Precisa ser consultado antes de preparar outro. */
  container: string | null;
  imagens: ImagensCarrossel; legenda: string;
  /** Falso quando a ideia mudou ou foi descartada depois do pedido. */
  vale: boolean;
};
export type PostPublicado = { midia: string | null; link: string | null };

type Linha = RowDataPacket & {
  attempt: number; status: 'pendente' | 'publicada' | 'falhou'; failure: MotivoFalha | null; container_id: string | null;
  permalink: string | null; notified_at: Date | null;
};
type Referencia = Pick<TarefaPublicacao, 'id' | 'revisao'>;
type Alvo = Omit<TarefaPublicacao, 'tipo' | 'tenant_id'>;

const filtro = 'tb_tenant_id = :tb_tenant_id AND tb_idea_carousel_idea_id = :id AND tb_idea_carousel_version = :revisao ' +
  "AND deleted = 'N'";
const daTentativa = filtro + ' AND attempt = :tentativa';
const referencia = ({ id, revisao }: Referencia) => ({ id, revisao });
const alvo = ({ id, revisao, tentativa }: Alvo) => ({ id, revisao, tentativa });

const motivos: Record<MotivoFalha, string> = {
  autorizacao: 'A ligação com o Instagram venceu ou foi retirada e precisa ser refeita.',
  limite: 'O Instagram atingiu o limite de publicações do dia. Tente amanhã.',
  imagem: 'O Instagram não conseguiu buscar as imagens.',
  ideia: 'A ideia mudou ou foi descartada depois do pedido.',
  configuracao: 'O servidor não está configurado para publicar.',
  instagram: 'O Instagram não confirmou a publicação.'
};

async function ler(db: TenantScopedRepository, ref: Referencia): Promise<Linha | undefined> {
  const [rows] = await db.execute<Linha[]>('SELECT * FROM tb_idea_carousel_publication WHERE ' + filtro, referencia(ref));
  return rows[0];
}

async function gravarPedido(
  db: TenantScopedRepository, ref: Referencia, tentativa: number, autor: number, dados: Record<string, unknown>
): Promise<void> {
  await db.execute(
    `INSERT INTO tb_idea_carousel_publication
      (tb_tenant_id, tb_idea_carousel_idea_id, tb_idea_carousel_version, attempt, tb_channel_link_requester_id, created_at, updated_at)
      VALUES (:tb_tenant_id, :id, :revisao, :tentativa, :autor, UTC_TIMESTAMP(), UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE attempt = :tentativa, status = 'pendente', failure = NULL,
        tb_channel_link_requester_id = :autor, updated_at = UTC_TIMESTAMP()`,
    { ...referencia(ref), tentativa, autor }
  );
  await gravarDecisao(db, { job: 'publicar_arte', entidade: 'ideia', entidade_id: ref.id,
    dados: { versao: ref.revisao, tentativa, vinculo_id: autor, ...dados } });
}

/** Pedido criado pela agenda na hora marcada, em nome de quem aprovou a arte. Repetir não cria outro. */
export async function enfileirarPublicacao(db: TenantScopedRepository, id: number): Promise<void> {
  const arte = await lerVersaoDaArte(db, id);
  if (arte?.status !== 'aprovada' || !arte.decisor) return;
  const ref = { id, revisao: arte.version };
  const atual = await ler(db, ref);
  if (atual && atual.status !== 'falhou') return;
  await gravarPedido(db, ref, (atual?.attempt ?? 0) + 1, arte.decisor, { agenda: true, source_hash: arte.source_hash });
}

const jaPublicada = (id: number, link: string | null) =>
  'A arte da ideia #' + id + ' já foi publicada.' + (link ? ' ' + link : '');

export class PublicacaoService {
  constructor(private readonly pool: MarketingPool) {}

  /** Diz se a arte aprovada pode ir ao ar. Só quem recebe `versao` deve mostrar o botão. */
  oferecer(vinculo: VínculoCanal, id: number): Promise<{ mensagem: string; versao?: number }> {
    return inTenantTransaction(this.pool, vinculo.context, async (db) => {
      if (!(await podeDecidir(db, vinculo))) return { mensagem: 'Só um aprovador pode publicar.' };
      const arte = await lerVersaoDaArte(db, id);
      if (arte?.status !== 'aprovada') return { mensagem: 'A ideia #' + id + ' não tem arte aprovada.' };
      const atual = await ler(db, { id, revisao: arte.version });
      if (atual?.status === 'publicada') return { mensagem: jaPublicada(id, atual.permalink) };
      if (atual?.status === 'pendente') return { mensagem: 'A publicação da ideia #' + id + ' já está em andamento.' };
      if (!(await instagramLigado(db))) return { mensagem: 'O Instagram ainda não está ligado a este cliente.' };
      return { mensagem: 'Arte da ideia #' + id + ' · versão ' + arte.version + ' pronta para o Instagram.', versao: arte.version };
    });
  }

  solicitar(vinculo: VínculoCanal, ref: Referencia): Promise<{ mensagem: string; retirar: boolean }> {
    return inTenantTransaction(this.pool, vinculo.context, async (db) => {
      if (!(await podeDecidir(db, vinculo))) return { mensagem: 'Só um aprovador pode publicar.', retirar: false };
      const atual = await ler(db, ref);
      if (atual?.status === 'publicada') return { mensagem: jaPublicada(ref.id, atual.permalink), retirar: true };
      if (atual?.status === 'pendente') return { mensagem: 'A publicação já está em andamento.', retirar: true };
      const arte = await lerVersaoDaArte(db, ref.id);
      if (arte?.version !== ref.revisao || arte.status !== 'aprovada') {
        return { mensagem: 'Esta versão não está aprovada.', retirar: true };
      }
      const ideia = await fonte(db, ref.id);
      // Com um envio anterior em dúvida, o pedido segue para descobrir se o post já saiu.
      if (!atual?.container_id && (!ideia || hashFonte(ideia) !== arte.source_hash)) {
        return { mensagem: 'A ideia mudou ou foi descartada depois da aprovação.', retirar: true };
      }
      const anterior = atual?.container_id ? undefined : await parteAnterior(db, ref.id);
      if (anterior) {
        return { mensagem: 'Antes dela falta sair a ideia #' + anterior.ideia + ', ' + anterior.rotulo + '.', retirar: false };
      }
      if (!(await instagramLigado(db))) return { mensagem: 'O Instagram não está ligado a este cliente.', retirar: false };
      const tentativa = (atual?.attempt ?? 0) + 1;
      await gravarPedido(db, ref, tentativa, vinculo.id, { source_hash: arte.source_hash });
      return { mensagem: 'Publicação solicitada. Aviso aqui quando terminar.', retirar: true };
    });
  }

  async pendentes(context: TenantContext): Promise<TarefaPublicacao[]> {
    const db = new TenantScopedRepository(this.pool, context);
    const [rows] = await db.execute<(RowDataPacket & { id: number; version: number; attempt: number })[]>(
      'SELECT tb_idea_carousel_idea_id AS id, tb_idea_carousel_version AS version, attempt FROM tb_idea_carousel_publication ' +
      "WHERE tb_tenant_id = :tb_tenant_id AND deleted = 'N' AND (status = 'pendente' OR (status = 'publicada' AND notified_at IS NULL)) " +
      'ORDER BY updated_at LIMIT 20'
    );
    return rows.map((row) => ({
      tipo: 'publicar_arte', tenant_id: context.tenantId, id: row.id, revisao: row.version, tentativa: row.attempt
    }));
  }

  preparar(context: TenantContext, tarefa: Alvo) {
    return inTenantTransaction(this.pool, context, async (db) => {
      const atual = await ler(db, tarefa);
      if (!atual || atual.attempt !== tarefa.tentativa) return undefined;
      if (atual.status === 'publicada') {
        return atual.notified_at ? undefined : { etapa: 'avisar', link: atual.permalink } as const;
      }
      if (atual.status !== 'pendente') return undefined;
      const arte = await lerVersaoDaArte(db, tarefa.id);
      if (arte?.version !== tarefa.revisao || arte.status !== 'aprovada') throw new Error('Publicação sem arte aprovada');
      const ideia = await fonte(db, tarefa.id);
      const pedido: PedidoPublicacao = {
        container: atual.container_id, imagens: arte.imagens, legenda: arte.legenda,
        vale: Boolean(ideia && hashFonte(ideia) === arte.source_hash)
      };
      return { etapa: 'publicar', pedido } as const;
    });
  }

  guardarContainer(context: TenantContext, tarefa: Alvo, container: string | null): Promise<boolean> {
    return inTenantTransaction(this.pool, context, async (db) => {
      const [result] = await db.execute<ResultSetHeader>(
        'UPDATE tb_idea_carousel_publication SET container_id = :container, updated_at = UTC_TIMESTAMP() WHERE ' +
        daTentativa + " AND status = 'pendente'", { ...alvo(tarefa), container }
      );
      return result.affectedRows === 1;
    });
  }

  /** Chamado só depois que o Instagram confirma. O post da semana ligado a esta versão acompanha o fato. */
  async confirmar(context: TenantContext, tarefa: Alvo, post: PostPublicado): Promise<void> {
    await inTenantTransaction(this.pool, context, async (db) => {
      const [result] = await db.execute<ResultSetHeader>(
        "UPDATE tb_idea_carousel_publication SET status = 'publicada', failure = NULL, ig_media_id = :midia, permalink = :link, " +
        'published_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP() WHERE ' + daTentativa + " AND status = 'pendente'",
        { ...alvo(tarefa), ...post }
      );
      if (result.affectedRows !== 1) return;
      await db.execute(
        "UPDATE tb_idea SET status = 'usada', updated_at = UTC_TIMESTAMP() WHERE tb_tenant_id = :tb_tenant_id AND id = :id " +
        "AND status IN ('classificada','em_pauta') AND deleted = 'N'", { id: tarefa.id }
      );
      await db.execute(
        "UPDATE tb_post SET status = 'publicado', ig_media_id = :midia, published_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP() " +
        'WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_carousel_idea_id = :id AND tb_idea_carousel_version = :revisao ' +
        "AND status NOT IN ('publicado','descartado') AND deleted = 'N'", { ...referencia(tarefa), midia: post.midia }
      );
    });
  }

  /** Devolve falso quando o post já saiu: a falha foi só no aviso. */
  falhar(context: TenantContext, tarefa: Alvo, motivo: MotivoFalha, agora = new Date()): Promise<boolean> {
    return inTenantTransaction(this.pool, context, async (db) => {
      const [result] = await db.execute<ResultSetHeader>(
        "UPDATE tb_idea_carousel_publication SET status = 'falhou', failure = :motivo, updated_at = UTC_TIMESTAMP() WHERE " +
        daTentativa + " AND status = 'pendente'", { ...alvo(tarefa), motivo }
      );
      if (result.affectedRows !== 1) return false;
      // Passada a hora marcada, a agenda não insiste: quem decide repetir é o aprovador.
      await db.execute(
        "UPDATE tb_post SET status = 'falhou', updated_at = UTC_TIMESTAMP() WHERE tb_tenant_id = :tb_tenant_id " +
        'AND tb_idea_carousel_idea_id = :id AND tb_idea_carousel_version = :revisao ' +
        "AND status = 'agendado' AND scheduled_at <= :agora AND deleted = 'N'", { ...referencia(tarefa), agora }
      );
      return true;
    });
  }

  async avisada(context: TenantContext, tarefa: Alvo): Promise<void> {
    await inTenantTransaction(this.pool, context, (db) => db.execute(
      'UPDATE tb_idea_carousel_publication SET notified_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP() WHERE ' +
      daTentativa + " AND status = 'publicada'", alvo(tarefa)
    ));
  }

  async textoDaFalha(context: TenantContext, tarefa: Alvo): Promise<string | undefined> {
    const atual = await ler(new TenantScopedRepository(this.pool, context), tarefa);
    if (atual?.status !== 'falhou' || atual.attempt !== tarefa.tentativa) return undefined;
    return 'Não publiquei a arte da ideia #' + tarefa.id + ' · versão ' + tarefa.revisao + '. ' + motivos[atual.failure ?? 'instagram'] +
      (atual.container_id ? ' Ao tentar de novo, confiro primeiro se o post já saiu.' : '');
  }
}
