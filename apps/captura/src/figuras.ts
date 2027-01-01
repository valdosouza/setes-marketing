import type { FiguraCapa } from '@setes/marketing-core';

const N = '#12283f', B = '#ffffff', A = '#1b3a5f', C = '#c5d3e6';
const r = (x: number, y: number, w: number, h: number, cor: string, raio = 0) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${raio}" fill="${cor}"/>`;
const c = (x: number, y: number, raio: number, cor: string) => `<circle cx="${x}" cy="${y}" r="${raio}" fill="${cor}"/>`;
const traco = (d: string, cor: string, largura: number) =>
  `<path d="${d}" fill="none" stroke="${cor}" stroke-width="${largura}" stroke-linecap="round" stroke-linejoin="round"/>`;
const visto = (x: number, y: number, raio: number) =>
  c(x, y, raio, N) + traco(`M${x - raio * .42} ${y + raio * .04}l${raio * .3} ${raio * .32}l${raio * .56} ${-raio * .66}`, B, raio * .2);
const barras = (x: number, y: number, h: number, cor: string) =>
  [[0, 10], [18, 6], [32, 16], [58, 6], [72, 10], [92, 20], [122, 6], [136, 12], [158, 6], [174, 16]]
    .map(([d, w]) => r(x + d!, y, w!, h, cor)).join('');
const janela = (x: number, y: number, w: number, h: number, fundo: string, topo: string) =>
  r(x, y, w, h, fundo, 24) + `<path d="M${x} ${y + 64}v-40a24 24 0 0 1 24-24h${w - 48}a24 24 0 0 1 24 24v40z" fill="${topo}"/>` +
  [0, 1, 2].map(n => c(x + 38 + n * 30, y + 32, 9, B)).join('');

// Desenhos planos de 640×480, encostados na base do painel da capa. Sem marca de terceiros.
const desenhos: Record<FiguraCapa, string> = {
  nota: r(150, 40, 350, 460, B, 20) + r(190, 84, 150, 28, N, 8) + r(190, 130, 220, 16, C, 8) +
    [190, 236, 282].map((y, n) => r(190, y, [180, 150, 196][n]!, 18, C, 9) + r(414, y, 48, 18, A, 9)).join('') +
    r(190, 330, 272, 4, C) + barras(190, 364, 120, N) + visto(506, 120, 78),
  calendario: r(110, 70, 430, 420, B, 28) + `<path d="M110 176V98a28 28 0 0 1 28-28h374a28 28 0 0 1 28 28v78z" fill="${N}"/>` +
    r(198, 34, 24, 76, A, 12) + r(428, 34, 24, 76, A, 12) +
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(n => r(150 + (n % 4) * 92, 214 + Math.floor(n / 4) * 88, 64, 60, n === 6 ? N : C, 12)).join('') +
    traco('M350 332l12 13l22-26', B, 9),
  conversa: `<path d="M90 60h340a32 32 0 0 1 32 32v128a32 32 0 0 1-32 32H170l-60 52v-52H90a32 32 0 0 1-32-32V92a32 32 0 0 1 32-32z" fill="${B}"/>` +
    r(104, 108, 300, 20, C, 10) + r(104, 146, 250, 20, C, 10) + r(104, 184, 170, 20, C, 10) +
    `<path d="M262 292h290a32 32 0 0 1 32 32v200H230V324a32 32 0 0 1 32-32z" fill="${N}"/>` +
    r(276, 340, 220, 20, B, 10) + r(276, 380, 262, 20, C, 10) + r(276, 420, 130, 20, C, 10) + r(420, 414, 12, 34, B, 4) +
    `<path d="M536 60q8 52 60 60q-52 8-60 60q-8-52-60-60q52-8 60-60z" fill="${N}"/>`,
  codigo: janela(70, 60, 510, 450, N, A) + [
    [110, 160, 90, B], [216, 160, 170, C], [150, 208, 130, C], [296, 208, 190, B], [150, 256, 220, C],
    [190, 304, 150, B], [356, 304, 90, C], [150, 352, 110, C], [110, 400, 190, B], [110, 448, 120, C]
  ].map(([x, y, w, cor]) => r(x as number, y as number, w as number, 20, cor as string, 10)).join('') + visto(566, 92, 62),
  celular: r(200, 20, 260, 500, N, 40) + r(218, 40, 224, 480, B, 26) + r(290, 54, 80, 14, N, 7) +
    barras(236, 150, 130, N) + r(180, 208, 300, 10, A, 5) +
    r(242, 320, 176, 20, C, 10) + r(242, 356, 120, 20, C, 10) + r(242, 402, 176, 56, N, 16) +
    traco('M310 430l12 12l24-26', B, 9) + traco('M110 130V90h40M530 90h40v40M110 300v40h40M570 300v40h-40', N, 14),
  estoque: [[90, 270], [330, 270], [210, 60]].map(([x, y]) =>
    r(x!, y!, 220, 200, B, 14) + r(x! + 86, y!, 48, 78, C) + r(x! + 24, y! + 148, 76, 16, N, 8) + r(x! + 24, y! + 172, 50, 10, C, 5)).join('') +
    r(50, 470, 540, 20, N, 10) + visto(470, 92, 62),
  grafico: r(80, 50, 500, 450, B, 28) + r(120, 92, 170, 24, N, 8) + r(120, 130, 110, 16, C, 8) +
    [[130, 110], [220, 160], [310, 140], [400, 220], [490, 280]].map(([x, h], n) => r(x!, 500 - h!, 56, h!, n === 4 ? N : C, 10)).join('') +
    traco('M158 346L248 296L338 306L428 226L518 166', A, 12) + c(518, 166, 18, A),
  migracao: janela(40, 150, 270, 250, C, A) + [226, 266, 306, 346].map((y, n) => r(70, y, [180, 120, 200, 90][n]!, 18, A, 9)).join('') +
    janela(330, 60, 270, 420, B, N) + r(360, 156, 210, 90, C, 14) + r(360, 266, 95, 80, C, 14) + r(475, 266, 95, 80, N, 14) + r(360, 372, 210, 20, C, 10) +
    c(320, 275, 54, N) + traco('M294 275h50M324 253l22 22l-22 22', B, 11),
  contrato: r(130, 30, 340, 470, B, 20) + r(176, 80, 190, 28, N, 8) +
    [136, 172, 208, 244].map((y, n) => r(176, y, [248, 220, 248, 150][n]!, 16, C, 8)).join('') +
    traco('M182 372q28-64 46-20t44-6t40 4t56-18', A, 9) + r(176, 396, 210, 6, N, 3) +
    `<path d="M548 130l46 46L420 350l-62 16l16-62z" fill="${N}"/>` + `<path d="M374 304l46 46l-62 16z" fill="${C}"/>`,
  doces: r(300, 300, 20, 190, B, 10) + c(310, 210, 130, B) + traco('M310 210a28 28 0 1 1 56 0a62 62 0 1 1-124 0a94 94 0 1 1 188 0', N, 26) +
    r(70, 380, 130, 90, N, 18) + `<path d="M70 425l-44-34v68zM200 425l44-34v68z" fill="${N}"/>` + r(112, 380, 16, 90, C) + r(146, 380, 16, 90, C) +
    `<path d="M440 400h150l-24 90H464z" fill="${A}"/>` + c(472, 380, 36, B) + c(556, 380, 36, B) + c(514, 346, 42, C),
  pizza: `<path d="M320 490L120 130q200-110 400 0z" fill="${B}"/>` + `<path d="M104 138q216-120 432 0" fill="none" stroke="${N}" stroke-width="44" stroke-linecap="round"/>` +
    c(250, 210, 34, N) + c(376, 220, 38, A) + c(310, 320, 34, N) + c(326, 176, 16, C) + c(270, 272, 14, C) + c(360, 300, 14, C) + c(322, 408, 14, A),
  oficina: `<path d="M70 390v-90q0-30 34-36l66-14l64-88q14-20 40-20h130q24 0 40 20l62 88l50 14q24 8 24 36v90z" fill="${B}"/>` +
    `<path d="M214 250l48-66q6-8 18-8h42v74zM346 176h54q12 0 18 8l46 66H346z" fill="${A}"/>` + [180, 470].map(x => c(x, 390, 62, N) + c(x, 390, 26, C)).join('') +
    r(40, 462, 560, 28, N, 8) + r(540, 292, 44, 22, N, 8),
  mercado: traco('M60 110h66l60 250h290', N, 22) + `<path d="M142 150h430l-52 170H184z" fill="${B}"/>` +
    [230, 310, 390, 470].map(x => r(x, 150, 10, 170, C)).join('') + r(160, 228, 390, 10, C) +
    r(220, 50, 90, 100, N, 12) + r(330, 76, 76, 74, A, 12) + c(462, 112, 40, N) + c(230, 424, 40, N) + c(436, 424, 40, N) + c(230, 424, 14, B) + c(436, 424, 14, B),
  caminhao: r(40, 120, 360, 270, B, 20) + `<path d="M416 200h96q16 0 26 14l60 84q6 10 6 22v70H416z" fill="${N}"/>` +
    `<path d="M446 228h58l46 66H446z" fill="${C}"/>` + r(90, 170, 120, 110, C, 10) + r(230, 210, 120, 70, A, 10) + r(90, 300, 260, 40, C, 10) +
    [140, 320, 510].map(x => c(x, 400, 52, N) + c(x, 400, 20, B)).join('') + r(20, 456, 600, 20, N, 10),
  maquininha: r(190, 30, 260, 470, N, 36) + r(222, 66, 196, 130, B, 16) + r(246, 92, 110, 16, C, 8) + r(246, 124, 148, 30, A, 8) +
    [0, 1, 2, 3, 4, 5, 6, 7, 8].map(n => r(226 + (n % 3) * 66, 226 + Math.floor(n / 3) * 58, 54, 44, C, 10)).join('') +
    r(226, 404, 84, 44, B, 10) + r(326, 404, 92, 44, A, 10) + `<g transform="rotate(-8 520 250)">${r(410, 180, 200, 130, B, 18)}${r(410, 212, 200, 28, A)}${r(430, 264, 70, 16, C, 8)}</g>`,
  nuvem: `<path d="M190 300q-90 0-90-80t86-84q26-92 126-92q92 0 118 82q94-2 100 86q0 88-96 88z" fill="${B}"/>` +
    traco('M270 210v-76M238 164l32-32l32 32', N, 18) + traco('M372 134v76M340 180l32 32l32-32', A, 18) +
    traco('M320 300v70M180 420v-40h280v40', N, 14) + r(110, 410, 140, 84, N, 14) + r(390, 410, 140, 84, N, 14) + r(130, 430, 100, 44, C, 6) + r(410, 430, 100, 44, C, 6),
  grafo: traco('M320 250L140 130M320 250L510 110M320 250L120 380M320 250L520 390M140 130L510 110M120 380L520 390', N, 10) +
    c(320, 250, 86, N) + `<path d="M320 196q8 46 54 54q-46 8-54 54q-8-46-54-54q46-8 54-54z" fill="${B}"/>` +
    [[140, 130, 54, B], [510, 110, 62, B], [120, 380, 58, A], [520, 390, 54, B]].map(([x, y, q, cor]) => c(x as number, y as number, q as number, cor as string)).join('')
};

const tracoFino = (d: string, cor: string, largura: number, opacidade: number) =>
  `<path d="${d}" fill="none" stroke="${cor}" stroke-width="${largura}" opacity="${opacidade}"/>`;
const tela = (desenho: string) => '<svg class="lamina__fundo" viewBox="0 0 1080 1350" aria-hidden="true">' + desenho + '</svg>';

function toldo(altura: number): string {
  return Array.from({ length: 9 }, (_, n) =>
    `<path d="M${n * 120} 0h120v${altura}a60 60 0 0 1-120 0z" fill="${n % 2 ? B : 'var(--toldo)'}"/>`).join('');
}
const dentes = (y: number) => 'M60 0H1020V' + y + Array.from({ length: 16 }, (_, n) => `l-30 ${n % 2 ? -34 : 34}l-30 ${n % 2 ? 34 : -34}`).join('') + 'z';

/** O mundo de cada assunto, atrás do texto: conversa, loja, cupom, tela de código e planta técnica. */
export function desenharFundo(pilar: string, capa: boolean): string {
  switch (pilar) {
    case 'ia': {
      const pontos = [[70, 210], [250, 90], [470, 170], [720, 250], [1030, 420], [60, 980], [330, 1130], [620, 1020], [860, 1120], [1020, 940]];
      const ligacoes = pontos.slice(1).map(([x, y], n) => `M${pontos[n]![0]} ${pontos[n]![1]}L${x} ${y}`).join('');
      return tela('<g opacity=".22">' + tracoFino(ligacoes, 'currentColor', 3, 1) + pontos.map(([x, y]) => c(x!, y!, 11, 'currentColor')).join('') + '</g>');
    }
    case 'produto':
      return tela(capa ? r(0, 0, 1080, 760, 'var(--accent)') + toldo(150) + r(0, 740, 1080, 26, N) : toldo(36));
    case 'fiscal':
      return tela(capa ? `<path d="${dentes(1130)}" fill="${B}"/>` : `<path d="${dentes(1160)}" fill="var(--papel)"/>`);
    case 'bastidores':
      return tela(r(0, 0, 1080, 76, N) + [0, 1, 2].map(n => c(50 + n * 42, 38, 13, ['#d7a5ee', B, C][n]!)).join('') +
        (capa ? r(0, 76, 112, 1274, N) : r(0, 76, 44, 1274, 'var(--calha)')));
    case 'projeto': {
      const linhas = Array.from({ length: 27 }, (_, n) => `M${n * 45} 0V1350M0 ${n * 52}H1080`).join('');
      return tela(tracoFino(linhas, 'currentColor', 2, .1) + tracoFino('M36 36H1044V1314H36z', 'currentColor', 5, .55) +
        tracoFino('M36 90v-54h54M990 36h54v54M1044 1260v54h-54M90 1314h-54v-54', 'var(--acento)', 14, 1));
    }
    default: return '';
  }
}

export function desenharFigura(figura: FiguraCapa): string {
  return '<svg viewBox="0 0 640 480" aria-hidden="true">' + desenhos[figura] + '</svg>';
}
