export const conteudoCarrossel = {
  figura: 'nota' as const,
  slides: [
    { tipo: 'texto' as const, titulo: 'A rejeição já diz o motivo', corpo: 'Leia o código e a mensagem antes de mexer no cadastro.' },
    { tipo: 'lista' as const, titulo: 'Antes de emitir, confira', itens: ['Cadastro do cliente', 'Cadastro do produto', 'Natureza da operação'] },
    { tipo: 'comparacao' as const, titulo: 'Corrija na origem', antes: 'Arrumar só aquela nota', depois: 'Acertar o cadastro' }
  ]
};
