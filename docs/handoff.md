# Handoff

- **Atualização.** 2026-12-31, Claude Code, na sessão de Valdo.
- **Base Git.** `main`, `a82ffc1` na abertura. Esta entrega altera somente `docs/handoff.md`, `docs/progress.md` e `docs/decisions.md`. Consulte `git log -1 -- docs/handoff.md` para o commit.
- **Servidor.** O ambiente da SaveInCloud foi religado e atualizado para `a82ffc1` em 2026-12-31, com a migração `0006` aplicada. Os três processos ficaram `online` e o webhook sem segredo responde 403. As artes não foram habilitadas e nenhuma ideia foi enviada ao bot depois da atualização.
- **Decisões novas.** Valdo respondeu às perguntas P-4 a P-8. O resumo está em [decisões](decisions.md), nas linhas `SETES-MARKETING#8` a `#12`.
- **Verificações.** Só documentação mudou. Build, lint e testes não foram executados nesta sessão.

## Trabalho para o Rodrigo

1. **Início sem MySQL.** Ao ligar o ambiente, captura e MCP registraram falha ao iniciar, com a orientação de conferir o MySQL, e não tentaram de novo. O endereço ficou em 502 até o nó Node.js ser reiniciado. A leitura provável é que o MySQL ainda não aceitava conexão e que o processo falhou sem encerrar, já que os `main.ts` usam `process.exitCode` e o PM2 só reinicia o que termina. Isso não foi reproduzido. Aceite: com o MySQL indisponível no início e disponível depois, os três processos voltam sozinhos.
2. **Palavra-chave por série.** Trocar o mapa por pilar de [carrossel.ts](../packages/marketing-core/src/editorial/carrossel.ts) pela tabela do [desenho, §4.4](desenho-artes-aprovacao-telegram.md#44-palavra-chave-e-série). Falta definir como reconhecer que o assunto é o ERP web, caso da palavra `WEB`. Proponha a regra a Valdo antes de implementar.
3. **Legenda até 1.500 caracteres.** O limite de 900 está em `carrossel.ts`, em `propostas.ts` e nas instruções de `apps/orquestrador/src/provedores.ts`.
4. **Série de carrossel no pilar `projeto`.** Aprovada. O nome ainda será escolhido por Valdo.
5. **F6.** Seguem pendentes o `/health` e a entrada externa do MCP, descritos no [repasse](repasse-f6.md).

## Pendências com Valdo

- Enviar uma ideia ao bot do servidor e conferir a classificação e o `/gerar`.
- Recuperar o Web SSH do nó, que recusa o login. O [ensaio de Chromium](../deploy/saveincloud/teste-chromium-no.sh) e a troca do registro do webhook dependem dele. O script do webhook que está no nó pode ser anterior ao do repositório e precisa incluir `callback_query` para os botões funcionarem.
- Escolher o nome da série de carrossel do pilar `projeto`.

**Próxima ação.** Corrigir o início sem MySQL. Até lá, confira o endereço depois de ligar o ambiente e reinicie o nó Node.js se aparecer "Application Down".

Para retomar, confira o diff e leia somente a [especificação da tarefa](specifications/README.md).
