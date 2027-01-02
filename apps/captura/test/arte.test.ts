import { describe, expect, it } from 'vitest';
import { figurasCapa, textoCarrosselSchema, type RoteiroCarrossel } from '@setes/marketing-core';
import { montarSlides } from '../src/arte.js';
import { desenharFigura, desenharFundo } from '../src/figuras.js';

const texto = {
  gancho: 'Nota <b> sem susto', destaque: 'sem susto', pergunta: 'Qual rejeição aparece aí?', legenda: 'Mande NOTA no direct.',
  figura: 'nota' as const,
  slides: [
    { tipo: 'texto' as const, titulo: 'Leia o motivo', corpo: 'Ela vem com código & mensagem.' },
    { tipo: 'lista' as const, titulo: 'confira', itens: ['cliente com ncm', 'Produto', 'Operação'] },
    { tipo: 'prompt' as const, titulo: 'Peça assim', prompt: 'Liste <os> riscos.' }
  ]
};
const roteiro: RoteiroCarrossel = { ...texto, pilar: 'fiscal', serie: 'Nota sem susto', palavra: 'NOTA' };

describe('slides do carrossel', () => {
  it('monta capa, três conteúdos e final, com o texto escapado', () => {
    const slides = montarSlides(roteiro, 'simbolo', 'marca');
    expect(slides).toHaveLength(5);
    expect(slides[0]).toContain('Nota &lt;b&gt; <span>sem susto</span>');
    expect(slides[1]).toContain('código &amp; mensagem');
    expect(slides[2]).toContain('lamina--cor');
    expect(slides[2]?.match(/<li>/g)).toHaveLength(3);
    expect(slides[2]).toContain('>Confira</h2>');
    expect(slides[2]).toContain('</b>Cliente com NCM</li>');
    expect(slides[3]).toContain('Liste &lt;os&gt; riscos.');
    expect(slides[4]).toContain('>NOTA</p>');
    expect(slides.join('')).not.toMatch(/undefined|<b> sem/);
  });

  it('mostra conselho ou evolução na comparação', () => {
    const comparar = (rotulos?: [string, string]) => montarSlides({ ...roteiro, slides: [texto.slides[0]!, texto.slides[1]!,
      { tipo: 'comparacao', titulo: 'O que mudou', antes: 'Cada um de um jeito', depois: 'Uma regra só', ...(rotulos ? { rotulos } : {}) }] }, 's', 'm')[3];
    expect(comparar()).toMatch(/Em vez de<.*Faça assim</);
    expect(comparar(['Antes', 'Hoje'])).toMatch(/<small>Antes<.*<small>Hoje</);
    expect(comparar(['Antes', 'Hoje'])).not.toContain('Em vez de');
  });

  it('dá a cada assunto um fundo próprio', () => {
    const fundos = ['ia', 'produto', 'fiscal', 'bastidores', 'projeto'].map(pilar => desenharFundo(pilar, true));
    expect(new Set(fundos).size).toBe(5);
    expect(fundos.join('')).not.toMatch(/NaN|undefined/);
    expect(desenharFundo('outro', true)).toBe('');
  });

  it('tem um desenho para cada figura', () => {
    expect(new Set(figurasCapa.map(desenharFigura)).size).toBe(figurasCapa.length);
    expect(figurasCapa.map(desenharFigura).join('')).not.toMatch(/NaN|undefined/);
  });

  it('recusa roteiro sem três slides, com campo de outro tipo ou com figura desconhecida', () => {
    expect(textoCarrosselSchema.safeParse(texto).success).toBe(true);
    expect(textoCarrosselSchema.parse({ ...texto, destaque: 'fora do gancho' }).destaque).toBe('sem susto');
    expect(textoCarrosselSchema.safeParse({ ...texto, slides: texto.slides.slice(0, 2) }).success).toBe(false);
    expect(textoCarrosselSchema.safeParse({ ...texto, figura: 'foguete' }).success).toBe(false);
    expect(textoCarrosselSchema.safeParse({ ...texto,
      slides: [{ tipo: 'lista', titulo: 'Confira', corpo: 'x' }, ...texto.slides.slice(1)] }).success).toBe(false);
  });
});
