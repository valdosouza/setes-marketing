# Handoff

- **Atualização.** 2027-01-01, Claude Code, na sessão de Valdo.
- **Base Git.** `main`, `e0110a9` publicado no GitHub e no servidor. Consulte `git log -1 -- docs/handoff.md` para o commit.
- **Entrega atual, publicada.** [`/health`](../apps/captura/src/http.ts) na captura, com o estado do banco e do [worker](../apps/orquestrador/src/saude.ts), e o [motivo da recusa](../packages/marketing-core/src/editorial/recusa.ts) do `/gerar` e do `/arte`: ideia inexistente, ainda não classificada, na pauta, usada ou descartada.
- **Início sem banco.** Início sem MySQL corrigido em [inicio.ts](../packages/marketing-core/src/db/inicio.ts). Captura, worker e MCP HTTP tentam de novo a cada 3 s enquanto o banco estiver indisponível. Senha errada, banco inexistente e migração pendente falham na hora, e o processo agora encerra de verdade, então o PM2 o reinicia. Os três exigem a `0007`; o MCP ainda conferia a `0004`. O MCP stdio e o ensaio `--arte-ideia` não esperam.
- **Entrega anterior.** Revisão do banco codificada na sessão de Valdo, a pedido dele. A [migração 0007](../db/migrations/0007_referencias_e_dominios.up.sql) renomeia as referências, cria as chaves estrangeiras e os `CHECK`, liga `tb_post` à versão aprovada da arte e leva a tabela de palavras para a configuração da Setes. Decisões `SETES-MARKETING#13` e `#14` em [decisões](decisions.md).
- **Comportamento.** A arte pode ser aprovada com a ideia já na semana. O carrossel escrito à mão aceita de 2 a 7 slides. O ajuste pedido sobrevive a uma geração que falha. A legenda da arte vai até 1.500 caracteres. As datas do carrossel são gravadas em UTC, e o pool fixa fuso, isolamento e modo estrito.
- **Contrato do MCP.** `posts_create_draft` e `posts_update` aceitam `arte_ideia_id`. `calendar_get_week` devolve `arte_aprovada` nas candidatas. Nada foi removido.
- **Deploy.** A `0007` confere os dados antes do primeiro `ALTER` e recusa sem alterar as tabelas se achar algo inválido. Captura e worker exigem a `0007` ao iniciar. Voltar o código para antes dela exige `pnpm migrate down`. O servidor está em `e0110a9` desde 2027-01-01, 12:35 UTC, com a `0007` aplicada no MySQL 8.4.13, a correção do início e os três processos no ar.
- **Verificações.** Do `/health` e das recusas: build, lint e 118 testes em MySQL 8.0.46 e Redis, com o worker derrubado para ver o `/health` passar a 503. O teste do Inspector não foi repetido, porque o MCP não mudou. No servidor, `GET /health` passou por 503 no reinício e ficou em 200, com `banco` e `orquestrador` verdadeiros; `/` responde 404 e o webhook sem segredo, 403. As novas mensagens ainda não foram vistas no Telegram. Do início sem banco: `pnpm build`, `pnpm lint` e 115 testes em MySQL 8.0.46, com cobertura do core de 94,33%. O teste do Inspector rodou à parte, com o limite por chamada elevado de 5 para 20 s: só abrir o Inspector levou até 5,1 s. A falha do servidor foi reproduzida num PM2 5.3 local: o processo falhava e continuava `online`. Com a correção, os três subiram sem reinício depois que banco e Redis voltaram. Num `Stop` e `Start` real do ambiente, em 2026-12-31, o endereço saiu de "Application Down" para 404 em cerca de 11 s, sem reiniciar o nó. Os três processos aparecem `online` no `nodejs.log` desse `Start`. No bot do servidor, Valdo viu uma ideia classificada e recebeu as opções de texto do `/gerar`.
- **Arte no servidor.** O [preparar-arte.sh](../deploy/saveincloud/preparar-arte.sh) roda em cada deploy: instala o Chromium em `/home/jelastic/chromium` e desenha um carrossel de exemplo com o código do worker, sandbox incluído. Em 2027-01-01 passou no nó: 2 PNG de 1080 × 1350 em 1,7 s. Se falhar, só avisa no `hooks.log`. O `ecosystem.config.cjs` do nó aponta `PLAYWRIGHT_BROWSERS_PATH` no worker. O webhook aceita `message` e `callback_query`. Valdo ligou `PROPOSTAS_COM_ARTE` em 2027-01-01, o nó foi reiniciado e as imagens do `/gerar` chegaram no Telegram. Os botões ainda não foram testados no servidor. Sobraram no nó a pasta `~/teste-chromium` e o `~/log/teste-chromium.log`, do primeiro ensaio.

## Trabalho para o Rodrigo

1. **Palavra `WEB`.** A tabela por série está pronta e usa `DEMO` nas séries de produto. Falta definir como reconhecer que o assunto é o ERP web, caso da palavra `WEB`. Proponha a regra a Valdo antes de implementar.
2. **Série de carrossel no pilar `projeto`.** Aprovada. O nome ainda será escolhido por Valdo.
3. **F6.** O `/health` está no ar. Segue pendente a entrada externa do MCP, descrita no [repasse](repasse-f6.md).

## Pendências com Valdo

- Testar no servidor os botões Ajustar, Aprovar e Descartar. O pilar `projeto` ainda não tem série de carrossel.
- Recuperar o Web SSH do nó, que recusa o login. O `deploy-pos.sh` serve de alternativa para rodar um script do repositório, com autorização. O script do webhook que está no nó pode ser anterior ao do repositório e precisa incluir `callback_query` para os botões funcionarem.
- Escolher o nome da série de carrossel do pilar `projeto`.

**Próxima ação.** Conferir no Telegram os três botões da arte e a resposta do `/gerar` com um número que não existe.

Para retomar, confira o diff e leia somente a [especificação da tarefa](specifications/README.md).
