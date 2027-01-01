import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import type { ImagensCarrossel, RoteiroCarrossel, TenantContext } from '@setes/marketing-core';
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
    readFile(join(identidade, 'tokens.css'), 'utf8'), readFile(join(identidade, 'moldes.css'), 'utf8'),
    dataUri(join(identidade, 'logos', 'setes-simbolo.png'), 'image/png'),
    dataUri(join(identidade, 'logos', 'setes-marca.png'), 'image/png'),
    Promise.all(fontes.map(async ([familia, pacote, peso]) => {
      const arquivo = require.resolve('@fontsource/' + pacote + '/files/' + pacote + '-latin-' + peso + '-normal.woff2');
      return '@font-face{font-family:"' + familia + '";font-weight:' + peso +
        ';src:url("' + await dataUri(arquivo, 'font/woff2') + '") format("woff2");}';
    }))
  ]);
  return { css: [...cssFontes, tokens, moldes, 'html,body{margin:0}'].join('\n'), simbolo, marca };
}

function escapar(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function montarSlides(roteiro: RoteiroCarrossel, simbolo: string, marca: string) {
  const pos = roteiro.gancho.indexOf(roteiro.destaque);
  if (pos < 0) throw new Error('Destaque fora do gancho');
  const gancho = escapar(roteiro.gancho.slice(0, pos)) + '<span class="destaque">' + escapar(roteiro.destaque) +
    '</span>' + escapar(roteiro.gancho.slice(pos + roteiro.destaque.length));
  const pilar = escapar(roteiro.pilar);
  const selo = '<span class="selo">' + escapar(roteiro.serie) + '</span>';
  return [
    '<article class="arte" data-theme="marinho" data-pilar="' + pilar + '">' +
      '<div class="arte__conteudo">' + selo + '<h1 class="gancho arte__gancho">' + gancho +
      '</h1><div class="barra"></div></div><footer class="arte__rodape"><img alt="" src="' + simbolo +
      '"><span class="apoio">@webmastersetes</span><span class="apoio arte__segue">arrasta →</span></footer></article>',
    '<article class="arte arte--sem-rodape" data-theme="marinho" data-pilar="' + pilar + '">' +
      '<div class="arte__conteudo">' + selo + '<div class="barra"></div>' +
      '<h2 class="titulo arte__titulo">' + escapar(roteiro.pergunta) + '</h2>' +
      '<p class="corpo arte__corpo">Mande no direct a palavra</p><p class="palavra-chave arte__chave">' +
      escapar(roteiro.palavra) + '</p><div class="arte__assinatura">' +
      '<div class="marca-cartao"><img alt="Setes" src="' + marca + '"></div>' +
      '<div><p class="apoio">Valdo, da Setes</p><p class="apoio">@webmastersetes</p></div></div></div></article>'
  ] as const;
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

async function renderizar(roteiro: RoteiroCarrossel, executavel?: string): Promise<[Buffer, Buffer]> {
  const { css, simbolo, marca } = await lerIdentidade();
  const navegador = await abrirNavegador(executavel);
  try {
    const page = await navegador.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1, offline: true });
    async function renderizarSlide(slide: string) {
      await page.setContent('<!doctype html><html lang="pt-BR"><meta charset="utf-8">' +
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; font-src data:; img-src data:">' +
        '<style>' + css + '</style><body>' + slide + '</body></html>', { timeout: 10_000 });
      const cabe = await page.evaluate(async () => {
        const usadas = await Promise.all(['700 72px "Roboto Condensed"', '800 112px "Roboto Condensed"', '400 40px Roboto', '500 30px Roboto']
          .map(f => document.fonts.load(f, 'çã')));
        await document.fonts.ready;
        const area = document.querySelector('.arte__conteudo');
        const titulo = document.querySelector<HTMLElement>('.gancho, .titulo');
        if (!area || !titulo || usadas.some(lista => !lista.length || lista.some(f => f.status !== 'loaded'))) return false;
        const margem = area.getBoundingClientRect();
        const linhas = titulo.offsetHeight / Number.parseFloat(getComputedStyle(titulo).lineHeight);
        return linhas < 4.1 && [...area.children].every(el => {
          const caixa = el.getBoundingClientRect();
          return caixa.top >= margem.top - 1 && caixa.bottom <= margem.bottom + 1 &&
            caixa.left >= margem.left - 1 && caixa.right <= margem.right + 1;
        });
      });
      if (!cabe) throw new Error('Texto fora das margens do molde ou fonte indisponível');
      return page.locator('article').screenshot({ type: 'png', timeout: 10_000 });
    }
    const [capa, final] = montarSlides(roteiro, simbolo, marca);
    return [await renderizarSlide(capa), await renderizarSlide(final)];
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
        const [capa, final] = await renderizar(roteiro, executavel);
        async function guardar(bytes: Buffer, slide: number): Promise<ImagensCarrossel[number]> {
          const sha256 = createHash('sha256').update(bytes).digest('hex');
          const caminho = await gravar(context, 'arte:' + id + ':' + versao + ':' + slide + ':' + sha256,
            { extensao: 'png', bytes });
          return { caminho, sha256, largura: 1080, altura: 1350 };
        }
        return [await guardar(capa, 1), await guardar(final, 2)];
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
    async carregar(context: TenantContext, imagens: ImagensCarrossel): Promise<[Buffer, Buffer]> {
      async function ler(meta: ImagensCarrossel[number]) {
        if (!meta.caminho.startsWith(context.tenantId + '/') || !/^\d+\/[a-f0-9]{64}\.png$/.test(meta.caminho)) {
          throw new Error('Arte fora da pasta do cliente');
        }
        const bytes = await readFile(join(raiz, meta.caminho));
        if (createHash('sha256').update(bytes).digest('hex') !== meta.sha256) throw new Error('Arte alterada');
        return bytes;
      }
      return [await ler(imagens[0]), await ler(imagens[1])];
    }
  };
}
