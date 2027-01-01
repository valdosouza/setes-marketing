export const ideiaStatus = ['capturada', 'classificada', 'em_pauta', 'usada', 'descartada'] as const;
export const postStatus = [
  'rascunho', 'aguardando_aprovacao', 'aprovado', 'agendado', 'publicado', 'falhou', 'descartado'
] as const;
export type IdeiaStatus = typeof ideiaStatus[number];
export type PostStatus = typeof postStatus[number];
export type SemanaStatus = 'aberta' | 'pronta' | 'aprovada';

const ideias: Record<IdeiaStatus, readonly IdeiaStatus[]> = {
  capturada: ['classificada', 'descartada', 'usada'],
  classificada: ['descartada', 'usada', 'em_pauta'],
  em_pauta: ['classificada', 'usada'],
  descartada: ['capturada'],
  usada: []
};

const posts: Record<PostStatus, readonly PostStatus[]> = {
  rascunho: ['aguardando_aprovacao', 'descartado'],
  aguardando_aprovacao: ['aprovado', 'rascunho', 'descartado'],
  aprovado: ['agendado', 'rascunho'],
  agendado: ['publicado', 'falhou', 'rascunho', 'descartado'],
  falhou: ['agendado', 'rascunho', 'descartado'],
  publicado: [],
  descartado: []
};

const semanas: Record<SemanaStatus, readonly SemanaStatus[]> = {
  aberta: ['pronta'],
  pronta: ['aprovada', 'aberta'],
  aprovada: []
};

function transicao<T extends string>(mapa: Record<T, readonly T[]>, de: T, para: T): T {
  if (!mapa[de]?.includes(para)) throw new Error('Transição inválida: ' + de + ' → ' + para);
  return para;
}

export const transicaoIdeia = (de: IdeiaStatus, para: IdeiaStatus) => transicao(ideias, de, para);
export const transicaoPost = (de: PostStatus, para: PostStatus) => transicao(posts, de, para);
export const transicaoSemana = (de: SemanaStatus, para: SemanaStatus) => transicao(semanas, de, para);
