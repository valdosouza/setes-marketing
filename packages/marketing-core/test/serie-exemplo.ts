/** Duas lições de três partes, com texto de exemplo. */
export function serieExemplo(total = 6) {
  return {
    serie: 'por_dentro_do_vault', publico: 'software_house',
    partes: Array.from({ length: total }, (_, n) => {
      const rotulo = 'Lição ' + (Math.floor(n / 3) + 1) + ', parte ' + (n % 3 + 1) + ' de 3';
      return {
        rotulo, resumo: rotulo + ': exemplo', fatos: 'Fato da ' + rotulo + '.',
        roteiro: {
          gancho: 'Parte ' + (n + 1) + ' da série', destaque: 'da série', pergunta: 'Próxima: parte ' + (n + 2), figura: 'grafo',
          legenda: 'Texto da parte ' + (n + 1) + '. Mande VAULT no direct.',
          slides: [
            { tipo: 'texto', titulo: 'Na parte anterior', corpo: 'O que já foi contado.' },
            { tipo: 'comparacao', titulo: 'O que mudou', antes: 'Cada um fazia de um jeito', depois: 'Todos seguem a mesma regra', rotulos: ['Antes', 'Hoje'] },
            { tipo: 'lista', titulo: 'O que foi feito', itens: ['Regras', 'Decisões', 'Testes'] }
          ]
        }
      };
    })
  };
}
