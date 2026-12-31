# Handoff

- **Atualização.** 2026-12-31, Claude Code, na sessão de Valdo.
- **Base Git.** `main`, `3bfd5ea` na abertura. Consulte `git log -1 -- docs/handoff.md` para o commit desta entrega.
- **Entrega.** Revisão do banco codificada na sessão de Valdo, a pedido dele. A [migração 0007](../db/migrations/0007_referencias_e_dominios.up.sql) renomeia as referências, cria as chaves estrangeiras e os `CHECK`, liga `tb_post` à versão aprovada da arte e leva a tabela de palavras para a configuração da Setes. Decisões `SETES-MARKETING#13` e `#14` em [decisões](decisions.md).
- **Comportamento.** A arte pode ser aprovada com a ideia já na semana. O carrossel escrito à mão aceita de 2 a 7 slides. O ajuste pedido sobrevive a uma geração que falha. A legenda da arte vai até 1.500 caracteres. As datas do carrossel são gravadas em UTC, e o pool fixa fuso, isolamento e modo estrito.
- **Contrato do MCP.** `posts_create_draft` e `posts_update` aceitam `arte_ideia_id`. `calendar_get_week` devolve `arte_aprovada` nas candidatas. Nada foi removido.
- **Deploy.** A `0007` confere os dados antes do primeiro `ALTER` e recusa sem alterar as tabelas se achar algo inválido. Captura e worker exigem a `0007` ao iniciar. Voltar o código para antes dela exige `pnpm migrate down`. O servidor está em `791b1b2` desde 2026-12-31, com a `0007` aplicada no MySQL 8.4.13 e os três processos no ar.
- **Verificações.** `pnpm build`, `pnpm lint` e 111 testes em MySQL 8.0.46, com cobertura do core de 94,38%. O teste do Inspector passou isolado: a primeira chamada dele leva cerca de 5 s, que é o limite do teste, e por isso falhou duas vezes antes. A migração também rodou numa cópia do banco local, que tem uma ideia e nenhum post. No servidor foram conferidos a migração, os processos e a resposta do endereço. Nenhuma ideia foi enviada ao bot depois da atualização, e o Chromium não foi exercitado.

## Trabalho para o Rodrigo

1. **Início sem MySQL.** Ao ligar o ambiente, captura e MCP registraram falha ao iniciar, com a orientação de conferir o MySQL, e não tentaram de novo. O endereço ficou em 502 até o nó Node.js ser reiniciado. A leitura provável é que o MySQL ainda não aceitava conexão e que o processo falhou sem encerrar, já que os `main.ts` usam `process.exitCode` e o PM2 só reinicia o que termina. Isso não foi reproduzido. Aceite: com o MySQL indisponível no início e disponível depois, os três processos voltam sozinhos.
2. **Palavra `WEB`.** A tabela por série está pronta e usa `DEMO` nas séries de produto. Falta definir como reconhecer que o assunto é o ERP web, caso da palavra `WEB`. Proponha a regra a Valdo antes de implementar.
3. **Série de carrossel no pilar `projeto`.** Aprovada. O nome ainda será escolhido por Valdo.
4. **F6.** Seguem pendentes o `/health` e a entrada externa do MCP, descritos no [repasse](repasse-f6.md).

## Pendências com Valdo

- Enviar uma ideia ao bot do servidor e conferir a classificação e o `/gerar`.
- Recuperar o Web SSH do nó, que recusa o login. O [ensaio de Chromium](../deploy/saveincloud/teste-chromium-no.sh) e a troca do registro do webhook dependem dele. O script do webhook que está no nó pode ser anterior ao do repositório e precisa incluir `callback_query` para os botões funcionarem.
- Escolher o nome da série de carrossel do pilar `projeto`.

**Próxima ação.** Corrigir o início sem MySQL. Até lá, confira o endereço depois de ligar o ambiente e reinicie o nó Node.js se aparecer "Application Down".

Para retomar, confira o diff e leia somente a [especificação da tarefa](specifications/README.md).
