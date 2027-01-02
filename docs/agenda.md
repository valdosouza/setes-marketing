# Agenda da semana

O bot monta a semana, pede a aprovação de cada arte e publica no dia e na hora só o que foi aprovado. Pedido de Valdo em 2027-01-01, registrado em [decisões](decisions.md).

## Uso

1. Na sexta, às 09:00, o bot monta a semana seguinte e manda o quadro com o dia, a hora e a ideia de cada post.
2. Cada arte chega com a frase "Se você aprovar, sai segunda, 11/1, às 07:45." e os botões de sempre.
3. **Aprovar** autoriza a saída naquele dia. **Ajustar** refaz a arte e mantém o dia. **Descartar** libera o dia.
4. `/agenda` mostra a situação. `/tirar ID` tira um post da agenda e devolve a ideia.

Uma arte aprovada fora da agenda oferece dois botões: **Publicar agora** e **Agendar**, com o próximo dia livre do assunto.

## Regras e critérios de aceite

| Regra | Comportamento |
|---|---|
| Um assunto por dia | `agenda.dias` na configuração do cliente. Setes: IA na segunda, quarta e sexta; produto na terça, ou bastidores se faltar produto; fiscal na quinta |
| Ordem das ideias | Urgente, depois a parte da vez de uma [série em partes](serie-em-partes.md), depois a que veio pelo Telegram, depois a mais antiga. Só ideia classificada, que não seja foto e ainda sem arte nem proposta de texto |
| Dia sem ideia | Aparece no quadro como "Sem ideia de". Se uma ideia do assunto chegar com mais de duas horas de folga, ela entra |
| Sem aprovação até a hora | Não sai. O bot avisa uma vez, o dia se perde e a ideia volta a ficar disponível |
| Hora marcada | O pedido de publicação é criado em nome de quem aprovou, uma vez só |
| Falha ao publicar | O post passa a `falhou`, o bot avisa e oferece **Publicar agora**. A agenda não insiste |
| Serviço fora do ar | Até três horas de atraso o post ainda sai. Depois disso, o bot pergunta |
| `/revisar ID` e a mudança, numa arte aprovada | O post guarda o dia e volta a esperar a aprovação. Sem ela, não sai |
| Ideia alterada depois da aprovação | Não sai. Vale a mesma conferência do **Publicar agora** |
| Limite do cliente | `limites.posts_semana` vale para a agenda |
| Cliente sem `agenda` na configuração | Nada é montado nem publicado sozinho |

## Como funciona

- O dia marcado é um `tb_post` com `scheduled_at`. Ele nasce em `aguardando_aprovacao`, passa a `agendado` com a aprovação, ligado à versão exata da arte, e termina em `publicado`, `falhou` ou `descartado`.
- A publicação usa a mesma fila e a mesma tabela do [Publicar agora](publicar-instagram.md), com a proteção contra post repetido.
- `tb_week.agenda_notified_at`, da [migração 0010](../db/migrations/0010_agenda.up.sql), evita repetir o quadro da semana. A migração também grava os assuntos da Setes, passa a montagem para a sexta e aceita carrossel nos cinco dias.
- Código: [agenda.ts](../packages/marketing-core/src/editorial/agenda.ts) e [vaga.ts](../packages/marketing-core/src/editorial/vaga.ts). Teste: [verificar-agenda.ts](../apps/orquestrador/test/verificar-agenda.ts).

## Limites

- A agenda só usa ideias que já estão no banco. Buscar ideias no Vault, nos produtos e na Receita são as próximas etapas.
- O post da agenda ocupa o dia na semana montada pelo MCP. Enquanto espera a aprovação, não pode ser editado por lá, e uma semana com posts da agenda não pode ser marcada como pronta.
- Só carrossel. Reels continuam manuais.
