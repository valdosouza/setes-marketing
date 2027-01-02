import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import type { ImagensCarrossel, RoteiroCarrossel, SlideConteudo, TenantContext } from '@setes/marketing-core';
import { desenharFigura, desenharFundo } from './figuras.js';
import { armazenamentoLocal } from './midia.js';

const identidade = fileURLToPath(new URL('../../../docs/identidade-instagram/', import.meta.url));
const require = createRequire(import.meta.url);
const fontes = [
  ['Roboto Condensed', 'roboto-condensed', 700], ['Roboto Condensed', 'roboto-condensed', 800],
  ['Roboto', 'roboto', 400], ['Roboto', 'roboto', 500]
] as const;

async function dataUri(arquivo: string, mime: string) {
  return 'data:' + mime + ';base64,' + (await readFile(arquivo)).toString('base64');
}

async function lerIdentidade() {
  const [tokens, moldes, simbolo, marca, cssFontes] = await Promise.all([
    readFile(join(identidade, 'tokens.css'), 'utf8'), readFile(join(identidade, 'carrossel.css'), 'utf8'),
    dataUri(join(identidade, 'logos', 'setes-simbolo.png'), 'image/png'),
    dataUri(join(identidade, 'logos', 'setes-marca.png'), 'image/png'),
    Promise.all(fontes.map(async ([familia, pacote, peso]) => {
      const arquivo = require.resolve('@fontsource/' + pacote + '/files/' + pacote + '-latin-' + peso + '-normal.woff2');
      return '@font-face{font-family:"' + familia + '";font-weight:' + peso +
        ';src:url("' + await dataUri(arquivo, 'font/woff2') + '") format("woff2");}';
    }))
  ]);
  return { css: [...cssFontes, tokens, moldes, ...['ia', 'fiscal', 'produto', 'bastidores', 'projeto'].map(p => '[data-pilar="' + p + '"]{--accent:var(--accent-' + p + ')}'),
    'html,body{margin:0}'].join('\n'), simbolo, marca };
}

function escapar(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// A IA às vezes começa o título ou escreve siglas em minúscula. O tamanho do texto não muda.
const inicial = (texto: string) => (texto.charAt(0).toLocaleUpperCase('pt-BR') + texto.slice(1))
  .replace(/\b(ncm|cfop|erp|tef|cbs|ibs|cnpj|xml)\b/giu, sigla => sigla.toUpperCase());
const icone = (d: string) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" ' +
  'stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
const visto = icone('M5 12.5l4.5 4.5L19 7.5');
const xis = icone('M6 6l12 12M18 6L6 18');
const seta = '<span class="lamina__seta">' + icone('M4 12h16M13 5l7 7-7 7') + '</span>';
const figuraDoPilar = {
  ia: 'conversa', fiscal: 'nota', produto: 'celular', bastidores: 'migracao', projeto: 'contrato'
} as const;

function conteudoDoSlide(slide: SlideConteudo): string {
  const titulo = '<h2 class="lamina__titulo">' + escapar(inicial(slide.titulo)) + '</h2>';
  switch (slide.tipo) {
    case 'texto':
      return titulo + '<p class="lamina__corpo">' + escapar(inicial(slide.corpo)) + '</p>';
    case 'lista':
      return titulo + '<ul class="lamina__lista">' +
        slide.itens.map(item => '<li><b>' + visto + '</b>' + escapar(inicial(item)) + '</li>').join('') + '</ul>';
    case 'comparacao': // O xis e o visto são do conselho. Dois fatos lado a lado levam só os rótulos.
      return titulo + '<div class="lamina__duelo"><div class="lamina__lado lamina__lado--antes"><small>' + (slide.rotulos ? escapar(slide.rotulos[0]) : xis + 'Em vez de') + '</small>' +
        escapar(inicial(slide.antes)) + '</div><div class="lamina__lado lamina__lado--depois"><small>' + (slide.rotulos ? escapar(slide.rotulos[1]) : visto + 'Faça assim') + '</small>' +
        escapar(inicial(slide.depois)) + '</div></div>';
    case 'prompt':
      return titulo + '<div class="lamina__janela"><header><i></i><i></i><i></i><span>Prompt</span></header><p>' +
        escapar(inicial(slide.prompt)) + '</p></div>';
  }
}

export function montarSlides(roteiro: RoteiroCarrossel, simbolo: string, marca: string): string[] {
  const pos = roteiro.gancho.indexOf(roteiro.destaque);
  if (pos < 0) throw new Error('Destaque fora do gancho');
  const frase = inicial(roteiro.gancho);
  const fim = pos + roteiro.destaque.length;
  const gancho = escapar(frase.slice(0, pos)) + '<span>' + escapar(frase.slice(pos, fim)) + '</span>' + escapar(frase.slice(fim));
  const slides = roteiro.slides ?? [];
  const total = slides.length + 2;
  const figura = roteiro.figura ?? figuraDoPilar[roteiro.pilar as keyof typeof figuraDoPilar] ?? 'nota';
  const selo = '<span class="lamina__selo">' + escapar(roteiro.serie) + '</span>';
  const abrir = (classe: string, tema: string) => '<article class="lamina ' + classe + '" data-theme="' + tema +
    '" data-pilar="' + escapar(roteiro.pilar) + '">';
  const pe = (n: number) => '<footer class="lamina__pe"><img alt="" src="' + simbolo + '"><span>@webmastersetes</span>' +
    '<span class="lamina__trilha">' + Array.from({ length: total }, (_, i) => i === n ? '<i class="atual"></i>' : '<i></i>').join('') +
    '</span>' + seta + '</footer></article>';
  return [
    abrir('lamina--capa', 'marinho') + desenharFundo(roteiro.pilar, true) + '<div class="lamina__topo">' + selo + '</div>' +
      '<div class="lamina__meio"><h1 class="lamina__gancho">' + gancho + '</h1></div>' +
      '<div class="lamina__figura">' + desenharFigura(figura) + '</div>' + pe(0),
    // O slide do meio leva a cor do pilar no fundo inteiro. Os tons claros do tema marinho garantem o contraste.
    ...slides.map((slide, n) => abrir('lamina--' + slide.tipo + (n === 1 ? ' lamina--cor' : ''), n === 1 ? 'marinho' : 'claro') + desenharFundo(roteiro.pilar, false) +
      '<div class="lamina__topo">' + selo + '<span class="lamina__numero">' + (n + 1) + '</span></div><div class="lamina__meio">' +
      conteudoDoSlide(slide) + '</div>' + pe(n + 1)),
    abrir('lamina--final', 'marinho') + desenharFundo(roteiro.pilar, false) + '<div class="lamina__topo">' + selo + '</div><div class="lamina__meio">' +
      '<h2 class="lamina__titulo">' + escapar(inicial(roteiro.pergunta)) + '</h2><p class="lamina__convite">Mande no direct a palavra</p>' +
      '<p class="lamina__balao">' + escapar(roteiro.palavra) + '</p></div><div class="lamina__assinatura"><div><img alt="Setes" src="' + marca +
      '"></div><p>Valdo, da Setes<br><span>@webmastersetes</span></p></div></article>'
  ];
}

function abrirNavegador(executavel?: string) {
  return chromium.launch({ chromiumSandbox: true, headless: true, timeout: 20_000,
    ...(executavel ? { executablePath: executavel } : {}) });
}

// O Instagram só aceita JPEG. A conversão parte do PNG aprovado, sem desenhar a arte de novo.
async function converterParaJpeg(imagens: readonly Buffer[], executavel?: string): Promise<Buffer[]> {
  const navegador = await abrirNavegador(executavel);
  try {
    const page = await navegador.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1, offline: true });
    const jpegs: Buffer[] = [];
    for (const bytes of imagens) {
      await page.setContent('<!doctype html><style>html,body{margin:0}img{display:block}</style>' +
        '<img src="data:image/png;base64,' + bytes.toString('base64') + '">', { timeout: 10_000 });
      const inteira = await page.evaluate(async () => {
        const imagem = document.querySelector('img');
        await imagem?.decode();
        return imagem?.naturalWidth === 1080 && imagem.naturalHeight === 1350;
      });
      if (!inteira) throw new Error('Imagem da arte fora do tamanho');
      jpegs.push(await page.screenshot({ type: 'jpeg', quality: 95, timeout: 10_000 }));
    }
    return jpegs;
  } finally {
    await navegador.close();
  }
}

async function renderizar(roteiro: RoteiroCarrossel, executavel?: string): Promise<Buffer[]> {
  const { css, simbolo, marca } = await lerIdentidade();
  const navegador = await abrirNavegador(executavel);
  try {
    const page = await navegador.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1, offline: true });
    async function renderizarSlide(slide: string) {
      await page.setContent('<!doctype html><html lang="pt-BR"><meta charset="utf-8">' +
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; font-src data:; img-src data:">' +
        '<style>' + css + '</style><body>' + slide + '</body></html>', { timeout: 10_000 });
      const cabe = await page.evaluate(async () => {
        const usadas = await Promise.all(['700 30px "Roboto Condensed"', '800 124px "Roboto Condensed"', '400 52px Roboto', '500 32px Roboto']
          .map(f => document.fonts.load(f, 'çã')));
        await document.fonts.ready;
        const arte = document.querySelector('.lamina');
        const area = document.querySelector('.lamina__meio');
        if (!arte || !area || usadas.some(lista => !lista.length || lista.some(f => f.status !== 'loaded'))) return false;
        const conferir = () => {
          const margem = area.getBoundingClientRect();
          return [...arte.querySelectorAll('.lamina__meio :not(svg, svg *), .lamina__topo > *')].every(el => {
            const caixa = el.getBoundingClientRect();
            const vertical = el.closest('.lamina__topo') ? true : caixa.top >= margem.top - 1 && caixa.bottom <= margem.bottom + 1;
            return vertical && caixa.left >= margem.left - 1 && caixa.right <= margem.right + 1 && el.scrollWidth <= el.clientWidth + 1;
          });
        };
        if (conferir()) return true;
        for (const degrau of ['lamina--media', 'lamina--compacta']) {
          arte.classList.remove('lamina--media');
          arte.classList.add(degrau);
          if (conferir()) return true;
        }
        return false;
      });
      if (!cabe) throw new Error('Texto fora das margens do molde ou fonte indisponível');
      return page.locator('article').screenshot({ type: 'png', timeout: 10_000 });
    }
    const imagens: Buffer[] = [];
    for (const slide of montarSlides(roteiro, simbolo, marca)) imagens.push(await renderizarSlide(slide));
    return imagens;
  } finally {
    await navegador.close();
  }
}

export function criarRenderArte(raiz: string, executavel?: string) {
  const gravar = armazenamentoLocal(raiz);
  let fila: Promise<unknown> = Promise.resolve();
  return {
    criar(context: TenantContext, id: number, versao: number, roteiro: RoteiroCarrossel): Promise<ImagensCarrossel> {
      const proximo = fila.then(async (): Promise<ImagensCarrossel> => {
        const slides = await renderizar(roteiro, executavel);
        async function guardar(bytes: Buffer, slide: number): Promise<ImagensCarrossel[number]> {
          const sha256 = createHash('sha256').update(bytes).digest('hex');
          const caminho = await gravar(context, 'arte:' + id + ':' + versao + ':' + slide + ':' + sha256,
            { extensao: 'png', bytes });
          return { caminho, sha256, largura: 1080, altura: 1350 };
        }
        return Promise.all(slides.map((bytes, n) => guardar(bytes, n + 1)));
      });
      fila = proximo.catch(() => undefined);
      return proximo;
    },
    paraJpeg(imagens: readonly Buffer[]): Promise<Buffer[]> {
      // Um Chromium por vez, para caber na memória do servidor.
      const proximo = fila.then(() => converterParaJpeg(imagens, executavel));
      fila = proximo.catch(() => undefined);
      return proximo;
    },
    async carregar(context: TenantContext, imagens: ImagensCarrossel): Promise<Buffer[]> {
      async function ler(meta: ImagensCarrossel[number]) {
        if (!meta.caminho.startsWith(context.tenantId + '/') || !/^\d+\/[a-f0-9]{64}\.png$/.test(meta.caminho)) {
          throw new Error('Arte fora da pasta do cliente');
        }
        const bytes = await readFile(join(raiz, meta.caminho));
        if (createHash('sha256').update(bytes).digest('hex') !== meta.sha256) throw new Error('Arte alterada');
        return bytes;
      }
      return Promise.all(imagens.map(ler));
    }
  };
}
