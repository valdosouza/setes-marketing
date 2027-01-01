# Desenvolvimento local

## Pré-requisitos e instalação

Use Node.js 24, pnpm **11.25.0** e Docker Compose para MySQL 8 e Redis. O Chromium é necessário para renderizar artes. As versões estão nos [manifests](../package.json) e no [Compose](../docker-compose.yml).

Crie o `.env` local a partir do [modelo](../.env.example) se ele ainda estiver ausente. Para o Compose padrão, conecte ao banco `marketing` em `127.0.0.1:3307` e ao Redis em `redis://127.0.0.1:6380`. O modelo de ambiente parte da porta MySQL `3306`. Use o usuário e a senha de desenvolvimento definidos pelo Compose.

```bash
pnpm install --frozen-lockfile
docker compose up -d --wait mysql redis
pnpm migrate up
pnpm seed
pnpm build
```

O seed cadastra a Setes como cliente nº 1 e preserva sua configuração e seu status ao ser repetido. Para criar outro cliente, use `pnpm admin tenant:create --arquivo cliente.json` com as propriedades `tenant` e `config`, conforme o [exemplo da Setes](../db/seeds/tenant-setes.json). Use `pnpm admin help` para ver os demais comandos. `pnpm db:up` inicia apenas o MySQL e `pnpm db:down` encerra os serviços do Compose.

## Ambiente

| Uso | Variáveis e condições |
|---|---|
| Serviços e CLI | `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USER`, `DB_PASSWORD` e `NODE_ENV`. `MASTER_KEY` é exigida ao cifrar credenciais persistidas e representa 32 bytes codificados em Base64 |
| Captura Telegram | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `MARKETING_MEDIA_ROOT`. `CAPTURA_HOST` e `CAPTURA_PORT` ajustam o listener. `ORQUESTRADOR_PORT` (padrão `3003`) é a porta local do worker que o `/health` consulta |
| Worker | `REDIS_URL`, `MARKETING_MEDIA_ROOT` compartilhada com a captura, `TELEGRAM_BOT_TOKEN`, `OPENAI_API_KEY`, `OPENAI_MODEL` e `WHISPER_USD_MINUTO`. A transcrição usa a OpenAI mesmo quando o texto usa Claude |
| Texto por IA | `IA_PROVEDOR` escolhe o classificador e `IA_PROVEDOR_GERACAO` escolhe o gerador. Para Anthropic, configure `ANTHROPIC_API_KEY` e, se necessário, `ANTHROPIC_MODEL`. Um modelo diferente do padrão exige as quatro tarifas `CLAUDE_USD_*`. A geração automática depende de `GERAR_PROPOSTAS_AUTOMATICAMENTE` |
| Carrossel | Aplique todas as migrações e configure `PROPOSTAS_COM_ARTE=true` na captura e no worker. `ARTE_CHROMIUM_PATH` aponta para um navegador instalado. Sem o caminho, instale o Chromium com `pnpm --filter @setes/captura exec playwright-core install chromium` |
| Instagram | `PUBLICACAO_URL` no worker, com a origem HTTPS da captura, e `MASTER_KEY`. `INSTAGRAM_ACCESS_TOKEN` só na primeira ligação. [Guia](publicar-instagram.md) |
| MCP | `MCP_TENANT_TOKEN` para stdio. No HTTP, o cliente envia Bearer e `MCP_HTTP_PORT` ajusta a porta local |

Mantenha a mídia numa pasta gravável fora do checkout. Registre variáveis novas no `.env.example` sem valores secretos. O CLI exibe códigos de vínculo e tokens no momento da emissão. O comando `tenant:purge` exige digitar o slug para confirmar a anonimização do cliente e a remoção da pasta de mídia. A reversão da migração `0002` exige tabelas sem registros anonimizados.

## Execução

| Comando na raiz | Serviço |
|---|---|
| `pnpm captura` | Captura em `127.0.0.1:3001` por padrão |
| `pnpm orquestrador` | Worker que processa tarefas pendentes dos clientes ativos |
| `pnpm orquestrador --arte-ideia 1` | Ensaio de desenvolvimento restrito às artes da ideia 1, com fila isolada por prefixo |
| `pnpm mcp:ideias:http` | Streamable HTTP local em `127.0.0.1:3002/mcp` por padrão |
| `node mcps/ideias/dist/main.js --stdio` | MCP local, executado pelo cliente configurado |

Para Telegram real, use bot de teste e webhook HTTPS. O [README](../README.md#captura-pelo-telegram) tem o vínculo e os comandos. O [guia semanal](montar-semana.md) descreve a configuração dos clientes MCP. A operação da SaveInCloud está no [repasse da F6](repasse-f6.md).

## Validação

- `pnpm build` compila o workspace. `pnpm typecheck` também está disponível.
- `pnpm lint` roda ESLint. O repositório não tem script separado de formatação. Siga o estilo dos arquivos do módulo.
- `pnpm test` roda Vitest. Para integração, defina `MARKETING_TEST_DB_URL` para um schema vazio `marketing_test` ou `marketing_test_<sufixo>` com sufixo de letras minúsculas e números, e `MARKETING_TEST_REDIS_URL` para o Redis de teste. A suíte aplica e reverte migrações no schema de teste e usa prefixos descartáveis no Redis. Telegram, Instagram e provedores de IA são simulados.
- `pnpm test:cov` mede a cobertura no core com mínimo de 80% de linhas. Use o schema isolado para incluir a integração. O teste extra do MCP Inspector é condicionado a `MARKETING_TEST_MCP_INSPECTOR`. Consulte o [teste de integração](../packages/marketing-core/test/admin.integration.test.ts) e o [helper do MCP](../mcps/ideias/test/verificar-mcp.ts) para o contrato da variável.
- Para documentação, confira os links relativos e `git diff --check`.

## Convenções no Git

O histórico usa `main` e mensagens curtas com prefixos como `feat:`, `fix:` e `docs:`. Não foi identificada política formal de branches ou pipeline de CI versionado na auditoria. Siga a branch da tarefa e as autorizações em [AGENTS.md](../AGENTS.md).
