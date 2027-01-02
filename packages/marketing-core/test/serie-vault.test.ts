import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { legendaConvida } from '../src/editorial/carrossel.js';
import { SerieEmPartesSchema } from '../src/index.js';

it('os oito princípios do Vault cabem na arte e cada post se entende sozinho', async () => {
  const serie = SerieEmPartesSchema.parse(JSON.parse(await readFile(new URL('../../../db/series/por-dentro-do-vault.json', import.meta.url), 'utf8')));
  expect(serie.partes.map(({ rotulo }) => rotulo)).toEqual(Array.from({ length: 8 }, (_, n) => `princípio ${n + 1} de 8`));
  for (const parte of serie.partes) {
    const { rotulo, roteiro } = parte;
    expect(roteiro.slides.map(({ tipo }) => tipo), rotulo).toEqual(['texto', 'texto', 'comparacao']);
    // Quem vê só um post precisa saber o que é o Vault, sem depender do anterior.
    expect(JSON.stringify(roteiro.slides), rotulo).toMatch(/Vault[^.]*pasta/);
    expect(JSON.stringify(roteiro), rotulo).not.toMatch(/post anterior|próximo post|na parte|copie|cole /i);
    expect(legendaConvida(roteiro.legenda, 'VAULT'), rotulo).toBe(true);
    // O repositório e o post são públicos: nada de pasta, endereço ou código interno.
    expect(JSON.stringify(parte), rotulo).not.toMatch(/[A-Z]:\\|https?:|svn|D-[A-Z]{2}\d|VT#/i);
  }
});
