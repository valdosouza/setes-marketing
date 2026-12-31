# Handoff

- **Atualização.** 2026-12-31, Claude Code, na sessão de Valdo.
- **Base Git.** `main`, `9019150` na abertura desta entrega. Consulte `git log -1 -- docs/handoff.md` para o commit.
- **Entrega atual.** Início sem MySQL corrigido em [inicio.ts](../packages/marketing-core/src/db/inicio.ts). Captura, worker e MCP HTTP tentam de novo a cada 3 s enquanto o banco estiver indisponível. Senha errada, banco inexistente e migração pendente falham na hora, e o processo agora encerra de verdade, então o PM2 o reinicia. Os três exigem a `0007`; o MCP ainda conferia a `0004`. O MCP stdio e o ensaio `--arte-ideia` não esperam.
- **Entrega anterior.** Revisão do banco codificada na sessão de Valdo, a pedido dele. A [migração 0007](../db/migrations/0007_referencias_e_dominios.up.sql) renomeia as referências, cria as chaves estrangeiras e os `CHECK`, liga `tb_post` à versão aprovada da arte e leva a tabela de palavras para a configuração da Setes. Decisões `SETES-MARKETING#13` e `#14` em [decisões](decisions.md).
- **Comportamento.** A arte pode ser aprovada com a ideia já na semana. O carrossel escrito à mão aceita de 2 a 7 slides. O ajuste pedido sobrevive a uma geração que falha. A legenda da arte vai até 1.500 caracteres. As datas do carrossel são gravadas em UTC, e o pool fixa fuso, isolamento e modo estrito.
- **Contrato do MCP.** `posts_create_draft` e `posts_update` aceitam `arte_ideia_id`. `calendar_get_week` devolve `arte_aprovada` nas candidatas. Nada foi removido.
- **Deploy.** A `0007` confere os dados antes do primeiro `ALTER` e recusa sem alterar as tabelas se achar algo inválido. Captura e worker exigem a `0007` ao iniciar. Voltar o código para antes dela exige `pnpm migrate down`. O servidor está em `0095aa9` desde 2026-12-31, com a `0007` aplicada no MySQL 8.4.13, a correção do início e os três processos no ar.
- **Verificações.** `pnpm build`, `pnpm lint` e 115 testes em MySQL 8.0.46, com cobertura do core de 94,33%. O teste do Inspector rodou à parte, com o limite por chamada elevado de 5 para 20 s: só abrir o Inspector levou até 5,1 s. A falha do servidor foi reproduzida num PM2 5.3 local: o processo falhava e continuava `online`. Com a correção, os três subiram sem reinício depois que banco e Redis voltaram. Num `Stop` e `Start` real do ambiente, em 2026-12-31, o endereço saiu de "Application Down" para 404 em cerca de 11 s, sem reiniciar o nó. O registro do nó não foi lido depois desse `Start`: o worker e o MCP não foram conferidos, nem se houve espera pelo banco. No servidor, nenhuma ideia foi enviada ao bot depois da `0007`, e o Chromium não foi exercitado.

## Trabalho para o Rodrigo

1. **Palavra `WEB`.** A tabela por série está pronta e usa `DEMO` nas séries de produto. Falta definir como reconhecer que o assunto é o ERP web, caso da palavra `WEB`. Proponha a regra a Valdo antes de implementar.
2. **Série de carrossel no pilar `projeto`.** Aprovada. O nome ainda será escolhido por Valdo.
3. **F6.** Seguem pendentes o `/health` e a entrada externa do MCP, descritos no [repasse](repasse-f6.md).

## Pendências com Valdo

- Enviar uma ideia ao bot do servidor e conferir a classificação e o `/gerar`.
- Recuperar o Web SSH do nó, que recusa o login. O [ensaio de Chromium](../deploy/saveincloud/teste-chromium-no.sh) e a troca do registro do webhook dependem dele. O script do webhook que está no nó pode ser anterior ao do repositório e precisa incluir `callback_query` para os botões funcionarem.
- Escolher o nome da série de carrossel do pilar `projeto`.

**Próxima ação.** Conferir no registro do nó os três processos depois do último `Start` e seguir com o `/health` da F6.

Para retomar, confira o diff e leia somente a [especificação da tarefa](specifications/README.md).
