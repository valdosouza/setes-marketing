# setes-marketing — repasse para o Rodrigo (F6 em diante)

**Escrito em**: 2026-12-11 · **Para**: Rodrigo (implementação) · **De**: sessão do Valdo que pôs o serviço no ar na SaveInCloud
entre 2026-12-07 e 2026-12-08.

Este documento é o resumo para continuar o trabalho. O detalhe, com horários e registros, está na documentação de deploy do Valdo,
fora do repositório; peça a ele o que precisar. Os arquivos de deploy citados aqui estão em
[`deploy/saveincloud/`](../deploy/saveincloud/) (§5).

## 1. Em que pé está

- **O ambiente existe e hoje está parado.** Em 2026-12-11 21:09 UTC o endereço
  `https://setes-marketing.sp1.br.saveincloud.net.br` responde **502 Environment stopped** (os outros endereços da conta respondem
  normalmente). Quem parou e quando não foi conferido: o portal pediu login, e só o Valdo entra. **Religar é com o Valdo** (portal
  → ambiente `setes-marketing` → `Start`).
- **O que roda lá quando está ligado** (código do `main` em `3f343ce`): `captura` (`0.0.0.0:3001`, é quem recebe a porta 80 do
  endereço), `orquestrador` e `mcp-ideias` (`--http`, `127.0.0.1:3002`), os três no PM2; MySQL 8.4 com o banco `marketing` (4
  migrações, cadastro da Setes) e Redis 7.2 (`noeviction`).
- **O `main` já está à frente do servidor.** Em 2026-12-11 o `main` tinha dois commits de 09 e 10/12 que o servidor ainda não
  recebeu (`3f110d0`, propostas de post e aprovação pelo Telegram pelos comandos `/gerar ID` e `/aprovar`, com a migração 0005;
  `0083917`, modelos da OpenAI e da Anthropic no orquestrador). O servidor ainda roda `3f343ce`. O próximo **Update from Git** leva
  os dois: o hook aplica a 0005 antes de recarregar (a captura nova não sobe sem ela). As quatro chaves novas do `.env.example`
  (`IA_PROVEDOR_GERACAO`, `GERAR_PROPOSTAS_AUTOMATICAMENTE`, `ANTHROPIC_MODEL`, `OPENAI_MODEL`) não estão na cópia local do `.env`
  do servidor (conferido só pelos nomes; o do nó não foi lido, o ambiente está parado). Pela leitura do código nenhuma é
  obrigatória no boot: todas têm padrão (`openai`, `false`, o modelo leve do Claude, `gpt-5.4-mini`;
  `apps/orquestrador/src/main.ts:13-16`, `classificador-config.ts:7,46`, `provedores.ts:18`). Com os padrões, a geração de
  propostas só roda a pedido (`/gerar ID`). Se quiser outro valor no servidor, diga ao Valdo o nome da chave e o valor. **Isso foi
  lido, não testado no servidor.**
- **O que já foi provado no servidor em 2026-12-08**: os três processos `online`; `POST /telegram/webhook` sem o segredo → 403; o
  webhook do `@setes_ideias_bot` apontado para o servidor; o Telegram do Valdo vinculado como aprovador (`/vincular`); um áudio dele
  virou ideia `classificada` em 11 s, com `transcrever` e `classificar_ideia` em `tb_usage`.
- **Não testado**: ligar o ambiente depois de parado. Pela leitura do script do serviço, ao ligar ele roda `pm2 start
  ecosystem.config.cjs` no ROOT e os três processos sobem sozinhos; falta ver acontecer.
- O webhook do bot **continua apontando para o servidor** (conferido em 2026-12-11: fila 0, sem erro registrado). Com o ambiente
  parado, mensagem mandada ao bot não é entregue; o Telegram guarda por no máximo 24 horas. O ambiente local de ninguém recebe
  mensagens desse bot enquanto o webhook estiver lá.

## 2. Como o código novo vai para o ar

1. Commit no `main` do GitHub (`valdosouza/setes-marketing`, hoje **público**: nada de segredo, `.env` ou dado de cliente no
   repositório).
2. No portal, o Valdo clica em **Update from Git** na linha do `ROOT` (o deploy automático a cada commit está **desligado**).
3. O portal baixa o `main` e roda o hook `Post`, que é o script `deploy-pos.sh` do nó (cópia em
   [`deploy/saveincloud/deploy-pos.sh`](../deploy/saveincloud/deploy-pos.sh)):
   `pnpm install --frozen-lockfile` → `pnpm build` → `pnpm migrate up` → `pm2 startOrReload ecosystem.config.cjs --update-env`.
   Testado em 2026-12-08 sem commit novo (~30 s). Se qualquer passo falhar, o deploy para e a versão anterior continua no ar.

**O que o deploy espera do repositório** — se mudar, avise antes, porque os arquivos do nó precisam mudar junto:

- `packageManager` `pnpm@11.25.0` e `pnpm-lock.yaml` em dia (a instalação é `--frozen-lockfile`);
- `pnpm build` gerando `apps/captura/dist/main.js`, `apps/orquestrador/dist/main.js` e `mcps/ideias/dist/main.js` (é o que o
  [`ecosystem.config.cjs`](../deploy/saveincloud/ecosystem.config.cjs) inicia; o MCP com `--http`);
- `pnpm migrate up` aplicando só o que falta, sem pedir nada (roda a cada deploy);
- configuração lida do `.env` da pasta de onde o processo roda (`/home/jelastic/ROOT/.env`, atalho para um arquivo fora do ROOT);
- a captura escutando em `CAPTURA_HOST`/`CAPTURA_PORT` (no servidor, `0.0.0.0:3001`);
- o webhook do bot registrado para `message` e `callback_query` desde 2027-01-01; antes era só `message`.

**Variável nova no `.env`**: o `.env` do servidor só o Valdo altera (as senhas e as chaves não passam por chat, documento ou
repositório). Diga o **nome** da chave e para que serve; sem ela no servidor, o processo novo cai no boot (a não ser que o código
tenha um padrão). A lista das 25 chaves que existem lá, só pelo nome, está na documentação de deploy do Valdo.

## 3. O que falta — código (F6 do prompt da etapa 1)

| O que | Estado hoje | Onde olhar |
|---|---|---|
| `/health` nos dois apps (IDEIAS.E5.P1.T1) | codificado em 2027-01-01, ainda fora do servidor. `GET /health` na captura é público e responde 200 ou 503 com `ok`, `banco` e `orquestrador`. O orquestrador atende só em `127.0.0.1:ORQUESTRADOR_PORT` (padrão 3003) e confere a fila no Redis e a última rodada de tarefas. O processo do MCP não entra na conta | `apps/captura/src/http.ts`, `apps/orquestrador/src/saude.ts` |
| Logs estruturados com `tenant_id` e sem segredos (T1) | não conferido no servidor | — |
| Script `set-webhook` (T2) | não existe; o webhook foi registrado por um script de fora do pacote, [`telegram-webhook.py`](../deploy/saveincloud/telegram-webhook.py), que lê o token e o segredo do `.env` e chama `setWebhook` com `secret_token` e `allowed_updates=["message","callback_query"]` | — |
| MCP alcançável de fora (T3: `tenant:mcp-token` para o Claude Desktop) | o MCP por HTTP escuta em `127.0.0.1` **fixo no código** e a porta 80 do ambiente vai só para a captura: o Claude Desktop do Valdo não alcança o banco de ideias do servidor. Precisa de desenho: host configurável e um caminho de entrada (mesma porta da captura com rota `/mcp`, ou outra porta exposta) | `mcps/ideias/src/main.ts:28` |
| Host padrão da captura | `127.0.0.1`; no servidor vem do `.env` (`CAPTURA_HOST=0.0.0.0`). Funciona; fica o registro | `apps/captura/src/main.ts:13` |
| Whisper escreve "SETS" no lugar de "Setes" | visto no áudio real de 2026-12-06; a classificação saiu certa | — |

Enquanto o MCP do servidor não for alcançável, há **dois bancos de ideias**: o do servidor (onde o bot grava desde 2026-12-08) e o
do PC do Valdo (onde o Claude Desktop monta a semana). O pedido de quinta não enxerga as ideias novas.

Depois da F6 vêm a etapa 2 (artes por template e aprovação no celular) e a etapa 3 (publicação no Instagram), como estão no
planejamento do Valdo (assuntos ARTE e PUBLI). A identidade visual aprovada está em [`identidade-instagram/`](identidade-instagram/).

**Etapa das artes: quem codifica é o Rodrigo** (decisão do Valdo em 2026-12-11, `SETES-MARKETING#7`). A sessão do Valdo que
preparou a etapa parou no desenho e não escreveu código. O desenho está em [desenho-artes-aprovacao-telegram.md](desenho-artes-aprovacao-telegram.md):
o que o Valdo decidiu (uma arte por ideia, carrossel de 2 slides, ajuste por modificação pedida), o roteiro e os limites de cada
campo, o render em PNG pelo Chromium sem tela, o álbum no Telegram com os botões Aprovar, Ajustar e Descartar, onde isso encaixa no
fluxo de propostas do commit `3f110d0` e o que está aberto. O teste do Chromium para o nó está em [`deploy/saveincloud/teste-chromium-no.sh`](../deploy/saveincloud/teste-chromium-no.sh);
**ainda não foi rodado no nó** (ambiente parado), e rodar é decisão do Valdo.

## 4. O que só o Valdo faz

- Religar o ambiente e manter o saldo da conta.
- Clicar em **Update from Git** a cada entrega (ou pedir para ligar o deploy automático).
- Qualquer mudança no `.env` do servidor e qualquer senha.
- Gerar o token do MCP (`pnpm admin tenant:mcp-token --slug setes`) quando o MCP for alcançável.
- As conferências "no cliente" do planejamento: T2 e T3 da IDEIAS.E5.P1 e a semana real de uso (IDEIAS.E5.P2).

## 5. Arquivos de deploy

Os arquivos **em uso** moram no nó, fora do `ROOT`. As cópias em [`deploy/saveincloud/`](../deploy/saveincloud/) servem de
referência: **mudar a cópia do repositório não muda o servidor**. Para mudar o que roda, combine com o Valdo (o arquivo do nó é
trocado à mão). O `deploy-pos.sh` e o `telegram-webhook.py` são iguais, byte a byte, aos do nó em 2026-12-08; o
`ecosystem.config.cjs` tem uma linha a mais no topo (`/* global module … */`), só para o `pnpm lint` do repositório passar.

| Arquivo | No nó | Para quê |
|---|---|---|
| [`ecosystem.config.cjs`](../deploy/saveincloud/ecosystem.config.cjs) | `/home/jelastic/ecosystem.config.cjs` (atalho no ROOT) | os três processos do PM2 |
| [`deploy-pos.sh`](../deploy/saveincloud/deploy-pos.sh) | `/home/jelastic/deploy-pos.sh` | o que roda depois de cada Update from Git |
| [`telegram-webhook.py`](../deploy/saveincloud/telegram-webhook.py) | `/home/jelastic/telegram-webhook.py` | confere ou troca o webhook do bot sem mostrar o token |
| [`preparar-arte.sh`](../deploy/saveincloud/preparar-arte.sh) | roda do próprio ROOT, chamado pelo `deploy-pos.sh` | instala o Chromium em `/home/jelastic/chromium` e desenha um [carrossel de exemplo](../deploy/saveincloud/verificar-arte.mjs) com o código do worker; a falha só avisa |
| [`teste-chromium-no.sh`](../deploy/saveincloud/teste-chromium-no.sh) | não está no nó | teste do Chromium sem tela para a etapa das artes; rodou em 2027-01-01, sem sandbox |

Nenhum deles contém segredo: os valores vêm do `.env` do servidor. Há mais um script no nó, `preencher-senhas.sh`, que pediu
as senhas ao Valdo e criou o banco; já foi usado e não foi copiado para cá.

Fazer o repositório ser a fonte desses arquivos (e trocar o script Python pelo `set-webhook`) é entrega da F6. **Cuidado**: não
crie `ecosystem.config.cjs` na raiz do repositório sem combinar. Hoje o `ROOT` do nó tem um atalho com esse nome, fora do controle
do git, e o Update from Git pode recusar a atualização por causa dele.

## 6. Armadilhas já pagas

- Rodar `pm2` no Web SSH com os processos fora sobe um daemon vazio, e aí o serviço da plataforma acha que o programa "já está no ar"
  e não sobe nada. Antes de reiniciar pelo portal: `pm2 kill` e `rm -f ~/nodejs.lock`.
- O portal instala com `npm` se `UPDATE_PACKAGES_ON_RESTART` voltar a `TRUE`: estraga a `node_modules` do `pnpm`.
- `pnpm build` chama `pnpm` pelo nome: no nó ele vem do `corepack`, em `/home/jelastic/.local/bin` (o hook põe no `PATH`).
- A compilação no nó usa ~520 MB com os processos no ar: o nó tem 1024 MB de limite. Dependência pesada nova pode estourar.
