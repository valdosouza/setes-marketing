# setes-marketing

Automação de conteúdo do Instagram, **multi-cliente desde a primeira linha**, com a Setes como tenant 1.
Plano técnico: "Automação do Instagram Setes — plano técnico dos MCPs" (claude.ai).
Prompt de execução e estado das fases: [`docs/prompt_marketing_etapa1.md`](docs/prompt_marketing_etapa1.md) — seção **RETOMAR POR AQUI**.

## Requisitos

- Node.js 22+ e pnpm 10 (`corepack enable`)
- MySQL 8 (testado também em MariaDB 10.11)

## Primeiros passos

```bash
pnpm install
cp .env.example .env          # preencha DB_* (e MASTER_KEY quando houver credenciais)
pnpm build
pnpm migrate up --create-db   # cria o banco 'marketing' e as tabelas
pnpm seed                     # cria a Setes como tenant 1 (idempotente)
```

## Comandos

| Comando | O que faz |
| --- | --- |
| `pnpm build` / `pnpm test` / `pnpm lint` | Compila, testa, verifica estilo |
| `pnpm test:cov` | Testes com cobertura |
| `pnpm migrate up \| down [--steps N \| --all] \| status` | Migrações versionadas em `db/migrations` |
| `pnpm seed [arquivo]` | Cria o tenant do arquivo (padrão: `db/seeds/tenant-setes.json`) |
| `pnpm admin help` | Administração de tenants (criar, vincular, token MCP, suspender, exportar, anonimizar na saída — LGPD) |

### Ativar a Setes (mesmo fluxo de qualquer cliente)

```bash
pnpm admin tenant:link-code --slug setes      # código para /vincular no Telegram (F3)
pnpm admin tenant:mcp-token --slug setes --descricao "Claude Desktop"   # token do MCP (F5)
```

## Testes de integração

Usam um banco **descartável** (os testes apagam e recriam as tabelas nele):

```bash
# PowerShell
$env:MARKETING_TEST_DB_URL="mysql://usuario:senha@127.0.0.1:3306/marketing_test"; pnpm test
# bash
MARKETING_TEST_DB_URL=mysql://usuario:senha@127.0.0.1:3306/marketing_test pnpm test
```

Sem a variável, só os testes de unidade rodam.

## Estrutura

```
packages/marketing-core   domínio, TenantContext, repositórios, config do tenant, cripto, migrações
apps/admin-cli            ativação e LGPD (camada fina sobre o core)
apps/captura              (F3) webhook do Telegram
apps/orquestrador         (F4) workers BullMQ
mcps/ideias               (F5) setes-ideias-mcp
db/migrations             SQL versionado (up/down)
db/seeds                  configuração do tenant 1
```

## Regras que o código garante

- Todo repositório de negócio exige `TenantContext`; SQL sem `:tb_tenant_id` é recusado; `tb_tenant_id` nunca vem de parâmetro.
- Banco no padrão da casa (`tb_`, inglês, `created_at`/`updated_at`/`deleted`); o número de cada registro é gerado pelo sistema, por cliente, sob a trava da linha do cliente — `AUTO_INCREMENT` só em `tb_usage` e `tb_decision_log` (D-M20, D-M21).
- Configuração do tenant validada por Zod antes de chegar ao banco; versionada, uma versão ativa por vez.
- Códigos de vínculo e tokens guardados só como hash SHA-256; credenciais com AES-256-GCM.
- Exportação e saída LGPD cobrem todas as tabelas com `tb_tenant_id`. A saída **anonimiza** (nada se apaga, D-M23): cada coluna está classificada em `db/tables.ts` — um teste falha se alguém criar tabela ou coluna nova sem classificação.
