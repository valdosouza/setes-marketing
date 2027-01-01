# Montar a semana no Claude, Codex ou ChatGPT

**Scope**: setes

Na rotina da Setes, o Valdo usa sempre o Claude e o responsável pela
implementação usa sempre o Codex. Cada um configura seu cliente MCP uma vez.
A escolha do provedor de classificação do orquestrador é independente.

## Ativar o MCP local

Na raiz do projeto, configure `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USER`
e `DB_PASSWORD` no arquivo `.env` local. Com o MySQL disponível, aplique as
migrações e crie o cadastro da Setes. Se `MCP_TENANT_TOKEN` já estiver preenchido
no `.env`, o servidor pode usar esse token.

```powershell
pnpm migrate up
pnpm seed
pnpm build
```

Se precisar de um novo token, gere-o com
`pnpm admin tenant:mcp-token --slug setes --descricao "Estação editorial"`
e salve o valor em `MCP_TENANT_TOKEN` no `.env` local.
Claude e Codex usam as mesmas ferramentas. Em máquinas ou perfis separados,
use tokens separados do mesmo cliente e conecte os servidores ao mesmo
banco `marketing` para compartilhar ideias e rascunhos.

## Codex local

No Windows, registre o MCP no Codex com o caminho local do Node.js 24 e o
arquivo compilado. O servidor carrega a conexão do MySQL e o token do `.env`
do projeto.

```powershell
codex mcp add setes-ideias-mcp -- "C:\Program Files\nodejs\node.exe" "D:\git\valdosouza\setes-marketing\mcps\ideias\dist\main.js" --stdio
codex mcp list
```

Abra uma nova sessão do Codex e peça que use `plan_get` no servidor
`setes-ideias-mcp`. No terminal interativo, use `/mcp` para conferir a conexão.
[Configuração MCP do Codex](https://developers.openai.com/codex/mcp)

## Claude Desktop

No Windows, adicione o servidor em
`%APPDATA%\Claude\claude_desktop_config.json`. Preserve as demais entradas de
`mcpServers`. Use o caminho do Node.js 24 que aparece ao executar
`where.exe node`. O MCP lê a configuração do banco e o token do `.env` na raiz
do projeto.
[Configuração de servidores MCP locais](https://modelcontextprotocol.io/docs/develop/connect-local-servers)

```json
{
  "mcpServers": {
    "setes-ideias-mcp": {
      "command": "C:\\Program Files\\nodejs\\node.exe",
      "args": ["D:\\git\\valdosouza\\setes-marketing\\mcps\\ideias\\dist\\main.js", "--stdio"]
    }
  }
}
```

Reinicie o Claude Desktop e verifique se o MCP aparece entre os conectores.
Guarde o token localmente. Para revogá-lo, use
`pnpm admin tenant:revoke-token --slug setes --id ID`.

## Pedido de quinta-feira

> Monte a semana {semana} com o setes-ideias-mcp. Leia primeiro o plano
> editorial com plan_get e o calendário com calendar_get_week. Siga o tema e a
> pauta da semana e confirme comigo o que vier em conferir.
> Use as ideias candidatas e preserve os rascunhos existentes. Crie os
> rascunhos que faltam para o perfil único @webmastersetes e marque a semana como pronta
> para revisão humana quando todas as posições do plano estiverem preenchidas.

Substitua `{semana}` por uma semana ISO, como `2026-W49`. No Claude, você também
pode pedir que use a skill `setes-agencia-conteudo`, se estiver instalada.
Use `posts_discard` depois de confirmar com o editor que um rascunho excedente
pode ser descartado. O descarte libera a posição e as ideias sem outro post
ativo. Quando a ideia candidata vier com `arte_aprovada`, crie o carrossel
informando `arte_ideia_id` e omita série, roteiro, legenda e palavra-chave: eles
são lidos da arte aprovada. As alterações pelo MCP gravam uma decisão em `tb_decision_log`. Envie
`modelo` quando o identificador do modelo estiver disponível.

O plano editorial também está disponível como recurso MCP
`setes://plano/editorial`. O orquestrador encontra a semana pronta e envia o
resumo aos chats vinculados. A aprovação humana continua sendo a etapa que
autoriza publicação.

As credenciais do MCP controlam o acesso à conta no marketing. A classificação
automática usa o provedor definido em `IA_PROVEDOR` no `.env` do orquestrador
(`openai` para GPT ou `anthropic` para Claude). A transcrição usa Whisper da
OpenAI nos dois modos. Você pode montar a semana em qualquer cliente MCP
compatível, independentemente dessa escolha.

## Aceite de uso real

Aplique a migração 0004 com `pnpm migrate up` e compile com `pnpm build`.
Para o teste de áudio, configure o bot e o webhook HTTPS pelo roteiro do
README. Preencha as credenciais do modo de classificação e a tarifa do
Whisper no `.env` local. Com MySQL e Redis ativos, rode `pnpm captura` e
`pnpm orquestrador` em terminais separados.

1. Vincule um chat de teste, envie um áudio identificável e anote a hora UTC e
   o número da ideia devolvido pelo bot. Confira em `/ideias` ou `ideas_list`
   que a ideia chegou a `classificada`.
2. Confira a transcrição e os dois lançamentos de consumo. Isole o teste em
   uma janela sem outros trabalhos para o mesmo cliente, pois `tb_usage`
   registra o cliente e a operação. Anote somente o ID da ideia, o estado e
   as operações `transcrever` e `classificar_ideia`.
3. Com autorização, guarde exemplos de texto, áudio e foto para os testes após
   substituir IDs de mensagens e chats, referências de arquivos e conteúdo
   pessoal por valores de teste. Preserve a estrutura dos eventos do Telegram.
4. No Claude Desktop, o Valdo executa o pedido semanal com as ideias já
   registradas. Confira no calendário os rascunhos e a semana `pronta` para
   revisão humana. Registre a semana ISO e os IDs dos rascunhos.

## ChatGPT no navegador

O ChatGPT web acessa um servidor MCP como plugin personalizado. Para este
servidor local, a opção privada é conectar o host por um Secure MCP Tunnel
e adicionar o plugin ao workspace autorizado. Essa ativação depende das
permissões do workspace e ainda precisa ser feita. O endereço `127.0.0.1`
abaixo serve para clientes que rodam na máquina do servidor.
[Conectar um MCP ao ChatGPT](https://developers.openai.com/api/docs/guides/custom-mcp-server)
· [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)

## Transporte HTTP local

Execute `pnpm mcp:ideias:http` e conecte o cliente ao endpoint
`http://127.0.0.1:3002/mcp` com o cabeçalho `Authorization: Bearer <token>`.
O serviço funciona sem sessão e autentica cada requisição. Use `MCP_HTTP_PORT`
para alterar a porta.

Para verificar a lista de ferramentas pelo MCP Inspector CLI com stdio, defina
`MCP_TENANT_TOKEN` localmente e execute:

```powershell
pnpm dlx @modelcontextprotocol/inspector@2.17.0 --cli --method tools/list node mcps/ideias/dist/main.js
```

Para repetir os testes automatizados com os dois transportes, compile o projeto,
defina `MARKETING_TEST_DB_URL` para um schema de teste e
`MARKETING_TEST_MCP_STDIO=1` e execute `pnpm test`.
