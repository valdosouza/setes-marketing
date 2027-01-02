# Série em partes

Uma série em partes é um conteúdo com ordem: cada post só sai depois que o anterior foi ao ar, mas começa e termina nele mesmo. A primeira é *Princípio do Vault*, com oito posts. Pedido de Valdo em 2027-01-01, com o conteúdo trocado e aprovado em 2027-01-02, registrado em [decisões](decisions.md).

## Uso

1. O texto das partes fica num arquivo, como o [da série do Vault](../db/series/por-dentro-do-vault.json). Cada parte tem rótulo, resumo, fatos que a sustentam e roteiro pronto.
2. `pnpm admin tenant:serie --slug CLIENTE --arquivo ARQUIVO` grava as partes. Repetir atualiza só as que ainda não têm arte.
3. A [agenda](agenda.md) coloca a parte da vez no próximo dia livre do assunto. A arte chega no Telegram com os botões de sempre.
4. `/serie` mostra o andamento. `/serie continuar` solta a parte em que a série parou.

## Regras e critérios de aceite

| Regra | Comportamento |
|---|---|
| Ordem | Uma parte nunca sai antes da anterior, nem pelo **Publicar agora** |
| Vaga do dia | Ideia urgente primeiro, depois a parte da vez, depois as outras ideias |
| Parte sem aprovação até a hora | Não sai. As partes seguintes andam junto, e a já aprovada continua aprovada no dia novo |
| `/tirar ID` ou **Descartar** | A série espera nessa parte. O dia fica para outra ideia |
| Falha ao publicar | A parte seguinte não passa na frente |
| Texto | Vem pronto do arquivo, sem chamar a IA. **Ajustar** e `/revisar ID` com a mudança usam a IA, que recebe os fatos da parte |
| Listas de ideias | As partes não aparecem em `/ideias` nem na classificação |
| Convite | A legenda precisa pedir a palavra da série no direct |

## Conteúdo da série do Vault

- Um princípio do Vault por post: o princípio, no que ele ajuda e a comparação. Caso real só quando ilustra direto.
- Cada post diz o que é o Vault e não depende de outro. O selo da arte é "Princípio do Vault", sem número.
- Sem nome de cliente, pasta, endereço ou código interno. Nada de "copie e mande para a sua IA".
- O convite oferece a lista dos oito princípios. Não há resposta automática: Valdo envia o texto abaixo a quem mandar VAULT.

```text
Os oito princípios do Vault, a pasta de textos que a nossa IA consulta:

1. Tudo fica escrito num lugar só. O que foi anotado não se explica de novo.
2. Não presumir. A IA mostra a fonte ou diz que não achou.
3. O dono decide. A IA pergunta, mostra opções e recomenda.
4. Toda decisão fica registrada, com data e motivo. Nenhuma é apagada.
5. Entender o que é antes de criar.
6. Só começa a programar com tudo decidido, e só termina com prova.
7. A IA prepara. Uma pessoa libera.
8. O que se aprendeu vira regra, instrução pronta ou agente.

Qual deles ajudaria mais no seu dia a dia?
```

## Como funciona

- A parte é uma ideia com uma linha em `tb_idea_episode`, da [migração 0011](../db/migrations/0011_serie_em_partes.up.sql): série, posição, rótulo, roteiro e a marca de espera.
- A série precisa de `em_partes: true` na configuração do cliente.
- A comparação aceita `rotulos`, como "Antes" e "Hoje". Sem eles, continua "Em vez de" e "Faça assim".
- Código: [serie.ts](../packages/marketing-core/src/editorial/serie.ts) e [episodio.ts](../packages/marketing-core/src/editorial/episodio.ts). Testes: [verificar-serie.ts](../apps/orquestrador/test/verificar-serie.ts) e [serie-vault.test.ts](../packages/marketing-core/test/serie-vault.test.ts).

## Limites

- As artes da semana são desenhadas em paralelo e podem chegar no Telegram fora de ordem. O dia vem em cada uma.
- Com três dias de IA por semana, os oito posts ocupam cerca de três semanas.
- O arquivo está num repositório público: depois de enviado, o texto pode ser lido antes dos posts.
