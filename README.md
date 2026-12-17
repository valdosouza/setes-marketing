# setes-marketing

**Scope**: setes

Backend de automação de conteúdo para Instagram, multi-cliente desde a primeira
linha, começando pela Setes.

## Estado

A Fase 1 reúne o monorepo, as migrações, o cadastro da Setes, a criptografia de
credenciais e a administração por linha de comando.

A Fase 2 adiciona os serviços de ideias, rascunhos, calendário semanal,
configuração editorial, consumo e auditoria. O calendário respeita o fuso e
o rodízio de cada cliente. O limite mensal conta as ideias criadas no mês
local, inclusive as descartadas. O limite semanal conta os posts da semana
que seguem ativos.

A Fase 3 adiciona a captura de ideias em chats privados do Telegram. A Fase 4
processa os registros em estado `capturada` e avisa quando uma semana está pronta.
A Fase 5 expõe as ferramentas de ideias, plano e rascunhos ao Claude e ao
Codex pelo mesmo MCP. O ChatGPT no navegador pode usar um plugin privado
conectado ao servidor.
O roteiro de ativação e o pedido semanal estão em [Montar a semana](docs/montar-semana.md).

## Captura pelo Telegram

Configure a conexão com o MySQL conforme abaixo e aplique as migrações. Defina
`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` e `MARKETING_MEDIA_ROOT` no ambiente
ou em um arquivo `.env` local. A pasta de mídia deve ser gravável e ficar fora
do repositório. A captura escuta em `127.0.0.1:3001` por padrão. Use
`CAPTURA_HOST` e `CAPTURA_PORT` para configurar o endereço.

```bash
pnpm build
pnpm captura
```

Para um teste real, o webhook do bot precisa apontar para uma URL HTTPS que
encaminhe `POST /telegram/webhook` ao serviço. Passe o mesmo
`TELEGRAM_WEBHOOK_SECRET` como `secret_token` ao configurar o webhook.
O bot lê texto, voz, áudio e foto de chats privados. Gere um vínculo com
`pnpm admin tenant:link-code --slug setes` e envie `/vincular CÓDIGO` ao bot.
O código expira em 24 horas e é consumido no primeiro vínculo.

Use `/ideias` para ler as últimas cinco ideias, `/urgente TEXTO` para registrar
uma ideia urgente e `/descartar ID` para descartá-la. O papel aprovador acessa
as ideias do cliente. O papel colaborador acessa as próprias ideias.

## Carrossel no Telegram

Com a migração `0006` aplicada, defina `PROPOSTAS_COM_ARTE=true` no `.env` da
captura e do orquestrador. Para o teste no Windows, `ARTE_CHROMIUM_PATH` pode apontar
para o Chrome instalado. Sem esse parâmetro, prepare o navegador com
`pnpm --filter @setes/captura exec playwright-core install chromium`.
Registre o webhook com `allowed_updates` contendo `message` e `callback_query`.

- Para um ensaio restrito à ideia 1, inicie o orquestrador local com
  `pnpm orquestrador --arte-ideia 1`. No chat privado do aprovador, use `/arte 1` para criar um álbum a partir
  da opção de texto já aprovada da ideia 1. Essa conversão reaproveita o texto
  e a legenda e roda sem chamar a IA.
- Use `/gerar ID` em uma ideia classificada para gerar um roteiro novo. Se
  `GERAR_PROPOSTAS_AUTOMATICAMENTE=true`, novos textos e áudios também geram
  o carrossel após a classificação.
- O bot envia capa e slide final, depois a legenda com **Aprovar**, **Ajustar**
  e **Descartar**. Ao tocar em **Ajustar**, responda à pergunta do bot com a
  alteração desejada. Também vale `/ajuste ID-VERSÃO TEXTO`.
- Os PNGs originais de 1080 × 1350 ficam na mídia local do cliente. O layout
  é o da Setes. Neste ensaio, mantém-se o limite de 900 caracteres na legenda
  e a palavra-chave é definida pelo pilar conforme o desenho. Um pilar sem
  série de carrossel fica pendente de configuração editorial.

## Duas propostas por ideia

Este fluxo de texto continua disponível com `PROPOSTAS_COM_ARTE=false`.

Com a migração `0005` aplicada e o orquestrador rodando, um chat vinculado como
aprovador pode usar `/gerar ID` para solicitar duas opções de post de uma ideia
que já aparece como `classificada` em `/ideias`. Cada opção tem gancho, texto e
legenda. A geração usa a voz e o catálogo do cliente e o provedor definido em `IA_PROVEDOR_GERACAO` (OpenAI por padrão).

O bot envia as opções aos chats aprovadores. Use um dos comandos
`/aprovar ID-TENTATIVA A` ou `/aprovar ID-TENTATIVA B` que aparecem na mensagem.
A escolha, a versão e o vínculo do aprovador ficam registrados no banco. A
proposta fica disponível para uso editorial. A publicação no Instagram é manual.

Para gerar automaticamente após classificar novas ideias de texto ou áudio vindas
do Telegram, defina `GERAR_PROPOSTAS_AUTOMATICAMENTE=true` no `.env` e reinicie
o orquestrador. Use `/gerar ID` também para pedir uma nova tentativa após falha.

### Ensaio local

1. Use um bot exclusivo de teste e mantenha o webhook do bot já usado na
   SaveInCloud. Preencha o `.env` local, inclusive `OPENAI_API_KEY` para o
   orquestrador, e faça `docker compose up -d --wait mysql redis`,
   `pnpm migrate up`, `pnpm seed` e `pnpm build`. O MySQL do Docker usa a
   porta local `3307`.
2. Rode `pnpm captura` e `pnpm orquestrador` em terminais separados. Crie
   um túnel HTTPS para a porta da captura e registre o webhook do bot
   de teste no caminho `/telegram/webhook` com o segredo do ambiente.
3. Gere o código com `pnpm admin tenant:link-code --slug setes --papel aprovador`,
   vincule o chat, mande um texto e confira o ID em `/ideias`. Repita com
   um áudio. Espere a classificação, solicite as opções com `/gerar ID` e
   aprove uma delas. O bot confirma qual opção foi escolhida.

## Processamento em fila

Com a conexão ao MySQL configurada, aplique as migrações até a `0005` e use a
mesma `MARKETING_MEDIA_ROOT` da captura. Configure `REDIS_URL`, `TELEGRAM_BOT_TOKEN`,
`OPENAI_API_KEY` e a tarifa `WHISPER_USD_MINUTO` no ambiente ou em `.env`.
Escolha o classificador de ideias no `.env` e reinicie o orquestrador após trocar.

| Configuração | Classificador | Chave usada para classificar |
|---|---|---|
| `IA_PROVEDOR=openai` | Modelo de `OPENAI_MODEL` | `OPENAI_API_KEY` |
| `IA_PROVEDOR=anthropic` | Modelo de `ANTHROPIC_MODEL` | `ANTHROPIC_API_KEY` |

Defina `OPENAI_MODEL=gpt-6-luna` no `.env` para usar o Luna no texto.
O padrão é `gpt-5.4-mini`. O modelo escolhido vale para cada tarefa configurada
para OpenAI. Para usar Claude nas duas tarefas, configure:

```dotenv
IA_PROVEDOR=anthropic
IA_PROVEDOR_GERACAO=anthropic
ANTHROPIC_MODEL=claude-haiku-5-5
```

`ANTHROPIC_MODEL` tem prioridade sobre `CLAUDE_MODEL_LEVE`. Se nenhum estiver
preenchido, o modelo Claude padrão é `claude-haiku-5-5`. Reinicie o orquestrador
após mudar a configuração. A transcrição de áudio continua usando Whisper.

Instalações anteriores que omitem `IA_PROVEDOR` continuam usando Claude.
Nos dois modos, o worker usa a chave da OpenAI para transcrever áudio.
O GPT usa a [tarifa padrão do modelo selecionado](https://developers.openai.com/api/docs/pricing).
O Haiku 5.5 usa a estimativa de custo padrão do projeto. Ao escolher outro modelo
em `ANTHROPIC_MODEL`, configure as quatro tarifas `CLAUDE_USD_*` em USD por milhão.

```bash
docker compose up -d --wait mysql redis
pnpm migrate up
pnpm build
pnpm orquestrador
```

O Redis local usa `127.0.0.1:6380`. O worker executa uma tarefa por cliente
por vez, transcreve áudio em português e classifica ideias pelo catálogo do
cliente. Uma foto com legenda é classificada pelo texto. Uma foto sem legenda
é enviada como imagem ao classificador selecionado. As chamadas com resposta de IA registram
consumo. Duas classificações inválidas deixam a ideia em `capturada` e geram
um aviso aos aprovadores. A semana marcada como pronta gera um resumo para
os chats vinculados. Consulte `resumo_status` em `calendar_get_week`. Se aparecer
`falhou`, use `week_mark_ready` com `reenviar_resumo: true` na mesma semana para
retomar a entrega. O worker pula os blocos com entrega já registrada. Uma
interrupção entre o aceite do Telegram e a gravação dessa confirmação pode
repetir o bloco em trânsito.

Para incluir o teste do orquestrador na suíte, configure
`MARKETING_TEST_REDIS_URL=redis://127.0.0.1:6380` junto de `MARKETING_TEST_DB_URL`.
O teste usa uma fila com prefixo descartável e simula os provedores externos.

O plano desta fase usa `whisper-1`. A OpenAI anunciou a desativação em
26 de fevereiro de 2027. Consulte a
[documentação de transcrição](https://developers.openai.com/api/docs/guides/speech-to-text?lang=curl).

## Requisitos

- Node.js 24
- pnpm 11.25.0
- MySQL 8 para as partes que usam banco

## MySQL local

```bash
pnpm db:up
```

O container expõe o MySQL em `127.0.0.1:3307`, com banco `marketing` e
credenciais de desenvolvimento definidas no `docker-compose.yml`.

```powershell
$env:DB_HOST="127.0.0.1"
$env:DB_PORT="3307"
$env:DB_DATABASE="marketing"
$env:DB_USER="marketing"
$env:DB_PASSWORD="marketing_dev_only"
pnpm migrate up
pnpm seed
```

O seed cria a Setes como cliente nº 1. A repetição preserva a configuração e o
status existentes. Para criar outro cliente, use um JSON com as propriedades
`tenant` e `config`, seguindo a estrutura de `db/seeds/tenant-setes.json`.

## Comandos

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm lint
pnpm admin help
pnpm admin tenant:list
pnpm admin tenant:config --slug setes
```

Os testes de integração usam `MARKETING_TEST_DB_URL` e exigem um schema vazio
chamado `marketing_test` ou `marketing_test_<sufixo>`. A suíte aplica e reverte
migrações e cria dados fictícios nesse schema. Use `pnpm test:cov` com essa
variável para verificar o mínimo de 80% de cobertura de linhas no core.

O comando `tenant:purge` exige que o operador digite o slug. Ele anonimiza
os registros do cliente e remove a pasta desse cliente em
`MARKETING_MEDIA_ROOT`. A reversão da migração 0002 exige que as tabelas
estejam sem registros anonimizados.

`MASTER_KEY` recebe uma chave de 32 bytes codificada em Base64 quando houver
credenciais para cifrar. A ativação exibe códigos e tokens pelo CLI no momento
da emissão.

Não versionar `.env`, credenciais ou tokens.
