import type { ConfigAtiva } from '@setes/marketing-core';

export const planoUri = 'setes://plano/editorial';

export function renderizarPlano({ config, fuso, version }: ConfigAtiva): string {
  return [
    '# Plano editorial · ' + config.marca.nome,
    'Versão ' + version + ' · Fuso ' + fuso,
    [config.marca.descricao_curta, config.marca.site, config.marca.whatsapp_comercial, config.marca.instagram].filter(Boolean).join('\n'),
    '## Voz\n' + config.voz.perfil_markdown,
    '## Pilares\n' + config.pilares.map(({ id, nome, peso_percentual }) =>
      '- ' + id + ' · ' + nome + ' · ' + peso_percentual + '%').join('\n'),
    '## Públicos\n' + config.publicos.map(({ id, nome }) => '- ' + id + ' · ' + nome).join('\n'),
    '## Séries\n' + config.series.map(({ id, nome, pilar_id, formato }) =>
      '- ' + id + ' · ' + nome + ' · ' + pilar_id + ' · ' + formato).join('\n'),
    '## Rodízio\nSemana inicial ' + config.rodizio.ancora_semana_iso + '\n' +
      config.rodizio.ciclos.map(({ rotulo, nome, pilares_foco }) =>
        '- ' + rotulo + ' · ' + nome + ' · ' + pilares_foco.join(', ')).join('\n'),
    config.calendario?.length ? '## Calendário\n' + config.calendario.map(({ semana, ciclo, pilar, tema }) =>
      '- ' + semana + ' · ' + ciclo + ' · ' + pilar + ' · ' + tema).join('\n') : '',
    '## Semana-padrão\n' + config.semana_padrao.map(({ dia, formatos, papel }) =>
      '- ' + dia + ' · ' + formatos.join(' ou ') + ' · ' + papel).join('\n'),
    '## Palavras-chave\n' + config.palavras_chave.map(({ palavra, destino }) => '- ' + palavra + ' · ' + destino).join('\n'),
    '## Limites\n- Ideias no mês · ' + (config.limites.ideias_mes ?? 'sem limite') +
      '\n- Posts na semana · ' + (config.limites.posts_semana ?? 'sem limite')
  ].filter(Boolean).join('\n\n');
}
