# setes-marketing — desenho das artes e da aprovação pelo Telegram (ARTE.E1 a E3)

**Status**: vivo · **Escrito em**: 2026-12-11 · **Para**: Rodrigo (implementação) · **De**: sessão do Valdo que preparou a etapa das
artes · **Passos da árvore**: `setes-marketing:ARTE.E1.P1`, `ARTE.E2.P1` e `ARTE.E3.P1` (planejamento do Valdo, fora do repositório)

Este documento é o desenho da etapa 2 para quem vai codificar. **Nenhum código de produto foi escrito por esta sessão** e nada foi
commitado no repositório. O que foi lido é o código do `main` em `0083917` (2026-12-10); o commit seguinte, `92ef44a` (2026-12-11),
só acrescentou `docs/repasse-f6.md` e `deploy/saveincloud/`, e as linhas citadas aqui continuam valendo. O que é decisão do Valdo
está no §1; o resto é recomendação, e cada ponto ainda aberto está no §9, com o número da pergunta na árvore da governança.

## 1. O que o Valdo decidiu (2026-12-11)

| Decisão | Registro |
|---|---|
| Uma arte por ideia, e não duas opções A e B | `SETES-MARKETING#6` |
| O carrossel tem 2 slides (capa e final). Revisto em 2027-01-01: são cinco, conforme as [decisões](decisions.md) | `SETES-MARKETING#6` |
| Se não gostar, ele pede uma modificação (botão Ajustar), em vez de escolher entre alternativas | `SETES-MARKETING#6` |
| Quem codifica esta etapa é o Rodrigo | `SETES-MARKETING#7` |

Os registros `SETES-MARKETING#N` são do caderno de decisões do Valdo, fora do repositório.

A contagem de 2 slides revê, só nesse ponto, a regra "5 a 7 slides" de `docs/identidade-instagram/README.md` (aprovada em
`SETES-MARKETING#2`). Moldes, cores, fontes e limites de texto continuam os da identidade.

## 2. O resultado esperado

Quando uma ideia mandada ao bot fica `classificada`, o serviço:

1. gera o roteiro do carrossel (série, capa, final, legenda e resposta de DM), validado, e pede de novo à IA quando vem fora do limite;
2. renderiza um PNG de 1080×1350 por slide, com os moldes da identidade da Setes;
3. manda ao Telegram dos aprovadores um álbum com as artes e, na mensagem seguinte, a legenda com os botões **Aprovar**, **Ajustar** e
   **Descartar**;
4. grava a decisão de cada clique na versão exata que foi mostrada.

Defeitos vistos nas duas opções de texto que o fluxo de hoje gerou para a ideia 1 do servidor, e que o roteiro novo precisa impedir:
o texto veio em bloco único, sem divisão em slides; a chamada dizia "Comente" para uma palavra que é de direct; a palavra-chave não
combinava com o assunto (DEMO num post de método de IA, que pede PROMPT).

## 3. O que existe hoje no `main` (`0083917`)

| O quê | Onde | Observação |
|---|---|---|
| Geração de duas opções de texto por ideia (`gancho` até 8 palavras, `texto` até 450, `legenda` até 900) | `packages/marketing-core/src/editorial/propostas.ts:11-21` e `apps/orquestrador/src/provedores.ts:181-204` | sem slides, sem série no resultado, palavra-chave livre |
| Estados da proposta: `pendente`, `pronta`, `enviada`, `falhou`, `aprovada`; a versão é a coluna `attempt`; `source_hash` amarra a proposta ao texto da ideia | `propostas.ts:27-31` e `db/migrations/0005_propostas.up.sql` | a chave é (cliente, ideia): uma proposta viva por ideia |
| Entrega por texto e aprovação pelo comando `/aprovar ID-TENTATIVA A\|B` | `propostas.ts:79-87` e `packages/marketing-core/src/captura/service.ts:67-83` | grava `chosen_option`, `approver_link_id`, `approved_at` e uma linha em `tb_decision_log` |
| Geração automática depois da classificação | `packages/marketing-core/src/processamento/service.ts:143-144`, ligada por `GERAR_PROPOSTAS_AUTOMATICAMENTE=true` | padrão `false`; só ideia de texto ou áudio vinda do Telegram |
| Canal do Telegram: só `sendMessage` e `getFile`, em JSON | `apps/captura/src/telegram.ts:45-47` e `:89-97` | não há envio de arquivo |
| Webhook: só lê `message` de chat privado | `apps/captura/src/telegram.ts:7-31` e `apps/captura/src/http.ts:45-47` | `callback_query` é descartado |
| Fila: uma tarefa por cliente por vez, 3 tarefas em paralelo no processo | `apps/orquestrador/src/fila.ts:40-64` e `:229` | o render entra aqui |
| Tabelas `tb_post` (com `script_json`, `caption`, `keyword`, `version`) e `tb_approval` (`post_id`, `version`, `decision`, `channel_link_id`) | `db/migrations/0001_fundacao.up.sql:124-175` | `tb_approval` existe e nenhum código a usa |
| Moldes, tokens e logos da identidade, como referência | `docs/identidade-instagram/` | carregam as fontes do Google pela internet |

Não existe nada de imagem, álbum ou botão: a busca por `sendMediaGroup`, `sendPhoto`, `inline_keyboard`, `callback_query` e
`playwright` no `main` não acha nada.

## 4. Roteiro

### 4.1 Forma

```json
{
  "serie": "prompt_semana",
  "slides": [
    { "molde": "capa", "gancho": "A IA erra menos com contexto", "destaque": "com contexto" },
    { "molde": "final", "pergunta": "Quer o prompt que eu uso?", "palavra_chave": "PROMPT" }
  ],
  "legenda": "…",
  "resposta_dm": "…"
}
```

O pilar não vem da IA: é o `pilar_id` da série no cadastro do cliente (`config.series`), e é ele que escolhe a cor (`data-pilar`).

Recomendação: validar a lista `slides` no caso geral (primeiro `capa`, último `final`, no meio `texto`, `codigo` ou `checklist`) e
tirar a quantidade de uma configuração, hoje fixa em 2. Assim os seis moldes ficam testados e voltar a 5 ou 7 slides é mudar um
número, não o código.

### 4.2 Limites de cada campo

Os limites são os escritos em `docs/identidade-instagram/moldes/*.md` e no `README.md` da identidade.

| Molde | Campo | Limite | Fonte |
|---|---|---|---|
| `capa` | `gancho` | até 8 palavras; frase normal, sem caixa alta; no render, até 4 linhas | `CapaCarrossel.md`; README "Voz e conteúdo" |
| `capa` | `destaque` | um trecho só, contíguo, que existe dentro do `gancho`; de preferência o fim da frase | `CapaCarrossel.md` |
| `final` | `pergunta` | até 8 palavras | `SlideFinal.md` |
| `final` | `palavra_chave` | uma das cadastradas em `config.palavras_chave` (hoje NOTA, DEMO, LEGADO, PROMPT, PROJETO, WEB) | `SlideFinal.md` |
| `texto` | `titulo` / `corpo` | até 8 palavras / até 30 palavras | `SlideTexto.md` |
| `codigo` | `titulo`, `rotulo`, `linhas` | até 8 linhas de até 38 caracteres, com as quebras já feitas; sem reticências | `SlideCodigo.md` |
| `checklist` | `titulo`, `itens` | 3 a 5 itens de até 5 palavras, sem ponto final | `SlideChecklist.md` |
| todos | qualquer texto de slide | sem emoji; emoji só na legenda | README "Voz e conteúdo" |

No slide final o texto "Mande no direct a palavra" e a assinatura ("Valdo, da Setes", "@webmastersetes", a marca no cartão branco) são fixos
do molde: não vêm da IA.

Divergência a corrigir na identidade: `tokens.json` (estilo `codigo`) diz "até 44 caracteres por linha"; o `README.md` e o
`SlideCodigo.md` dizem 38. Pela conta, a janela tem 844 px úteis (1080 − 2×80 de margem − 2×2 de borda − 2×36 de recuo) e a Roboto
Mono em 32 px avança 19,2 px por caractere: cabem 43, e 44 já quebram. Vale 38; a conta não foi medida num navegador.

### 4.3 Legenda e resposta de DM

- `legenda`: o texto do post. Com 2 slides o conteúdo da ideia mora aqui, em parágrafos curtos, um exemplo concreto, sem inventar
  fato, número ou resultado. Termina com uma chamada só, na forma "mande PALAVRA no direct". Validar: contém a `palavra_chave`,
  contém "direct" e não contém "comente". Limite: o de hoje é 900 caracteres (`propostas.ts:14`); o Instagram aceita 2.200. Ver §9.
- `resposta_dm`: o que o Valdo responde a quem manda a palavra no direct. Não vai à arte nem ao post. Limite sugerido: 500 caracteres.

### 4.4 Palavra-chave e série

Recomendação: a palavra-chave não é escolha livre da IA. Ela sai do assunto por uma tabela no cadastro do cliente, e a validação
recusa o que fugir dela. Proposta de tabela, a partir do `destino` de cada palavra em `db/seeds/tenant-setes.json`:

| Série (pilar) | Palavra |
|---|---|
| Prompt da semana, Pílula de IA (`ia`) | PROMPT |
| Nota sem susto, Reforma em 60 segundos (`fiscal`) | NOTA |
| Funciona assim, Um dia na loja (`produto`) | DEMO; WEB quando o assunto é o ERP web |
| Legado com IA, Diário da migração (`bastidores`) | LEGADO |
| Do zero ao contrato (`projeto`) | PROJETO |

A série do carrossel precisa ter `formato` `carrossel`. A ideia pode chegar classificada numa série de Reel (`suggested_series`):
nesse caso usa-se a série de carrossel do mesmo pilar. O pilar `projeto` só tem série de Reel: ver §9.

### 4.5 Validação e novo pedido à IA

- Esquema em zod, estrito, mais as regras que o zod sozinho não cobre: contagem de palavras, `destaque` dentro do `gancho`, série e
  palavra dentro do cadastro, regras da legenda, ausência de emoji nos slides.
- Resposta fora do limite: pedir de novo à IA mandando a lista do que foi recusado, no máximo duas vezes; depois disso a proposta vai
  para `falhou` e o aviso aos aprovadores sai pelo caminho que já existe (`fila.ts:213-218`). É o mesmo padrão da classificação
  (`classification_failures`).
- Cada chamada grava o consumo em `tb_usage` e a decisão em `tb_decision_log`, como hoje (`propostas.ts:174-191`).
- O texto recusado pelo render (§5.3) volta por este mesmo caminho: é uma recusa a mais, com o motivo.

## 5. Render

### 5.1 Moldes como templates do sistema

- `tokens.css`, `moldes.css` e os logos saem de `docs/identidade-instagram/` para dentro de um pacote do sistema e passam a ser a
  fonte única; a pasta de `docs/` fica com a galeria e as regras, apontando para eles.
- O HTML de cada slide é montado por função, com escape de todo texto. Nada de HTML vindo da IA.
- As fontes vão empacotadas no projeto e carregadas por `@font-face` de arquivo local: Roboto Condensed 700 e 800, Roboto 400 e 500,
  Roboto Mono 400. Os pacotes `@fontsource/*` do npm trazem os arquivos; confira a licença no pacote. Nenhum pedido à internet na
  hora do render.
- ARTE.E1.P1.T1 pede os tokens na configuração do cliente (`tb_tenant_config`): cores por pilar, fontes, logo e textos fixos da
  assinatura entram em `config`, e o CSS do render é gerado a partir deles. O `tokens.json` da identidade é o valor inicial da Setes.

### 5.2 Como gerar o PNG

- `playwright-core` e só o Chromium sem tela (`chromium-headless-shell`). O Playwright completo e o ffmpeg não são necessários.
- Página com `viewport` 1080×1350 e `deviceScaleFactor` 1; `page.setContent`; esperar `document.fonts.ready`; captura do `article`.
- Um navegador por tarefa, aberto e fechado nela. Um render por vez no processo, mesmo com a fila em 3 tarefas paralelas.
- Guardar os PNG fora do repositório, sob `MARKETING_MEDIA_ROOT/<cliente>/`, com nome que não se adivinha, e registrar por versão:
  ideia, tentativa, ordem do slide, caminho, largura, altura e SHA-256. É a `mk_arte` da árvore (ARTE.E2.P1.T1); o nome e a forma da
  tabela seguem a regra de nomes do banco do projeto (D-M20 a D-M23).

### 5.3 Recusa de texto que não cabe

Medido na própria página, antes da captura. Qualquer uma destas condições recusa o slide, com o motivo:

- algum elemento de `.arte__conteudo` com a caixa fora da área de conteúdo, ou `scrollHeight` maior que `clientHeight`;
- gancho com mais de 4 linhas (altura do elemento dividida pela altura de linha);
- linha de código mais larga que a janela. Atenção: `moldes.css` usa `white-space: pre-wrap` em `.janela__corpo`, então a linha
  longa quebra em vez de vazar. Para medir, compare o número de linhas desenhadas com o de linhas do texto, ou meça com
  `white-space: pre`;
- selo (`white-space: nowrap`) mais largo que a área;
- fonte da identidade não carregada (`document.fonts.check`): com a fonte reserva as medidas mudam, então não se gera arte.

A regra da identidade é cortar palavras, nunca reduzir a fonte.

### 5.4 O Chromium no nó da SaveInCloud (o risco maior)

**Não foi testado no nó**: o ambiente `setes-marketing` está parado desde antes de 2026-12-11 21:09 UTC ("502 Environment stopped";
ligar é com o Valdo). O que foi medido é um ensaio local, em WSL Ubuntu 24.04 com Node 26, sem root:

| Medida | Resultado |
|---|---|
| Bibliotecas de sistema que o Chromium sem tela do Playwright 1.66.0 pede e um sistema enxuto não tem | `libnss3.so`, `libnssutil3.so`, `libnspr4.so` e `libasound.so.2` |
| Plano B sem root | os pacotes `nspr`, `nss-util`, `nss`, `nss-softokn`, `nss-softokn-freebl` e `alsa-lib` do AlmaLinux 9 (repositório oficial, AppStream), abertos numa pasta de usuário (6,9 MB) e apontados por `LD_LIBRARY_PATH`: o Chromium abriu e renderizou |
| 7 PNG de 1080×1350 | cerca de 3 s no total, com o navegador abrindo; 0,13 a 0,3 s por imagem |
| Memória do Chromium no pico | 208 MB proporcional (PSS); 456 MB somando o RSS dos processos, que conta duas vezes o que é compartilhado |
| Disco | 296 MB (Chromium sem tela e ffmpeg que o instalador traz junto) |

O que isso diz e o que não diz: o nó tem 1024 MB de limite; em 2026-12-08 os três processos usavam cerca de 170 MB em repouso e,
durante a compilação do deploy, cerca de 250 MB deles mais o pico de cerca de 520 MB da compilação
(medidas da documentação de deploy do Valdo, fora do repositório). Um pico perto de 210 MB cabe com o serviço em repouso e **não cabe com folga
durante a compilação do deploy**: o render não pode rodar junto com um deploy. Falta ver no nó: se as
bibliotecas estão lá ou se o plano B é necessário, se o Chromium abre com a proteção padrão (sandbox) no contêiner, a memória real e
o espaço em disco.

O teste do nó está pronto: [teste-chromium-no.sh](../deploy/saveincloud/teste-chromium-no.sh) faz tudo numa rodada (instala em `~/teste-chromium`, tenta
o plano B sozinho se faltar biblioteca, renderiza 7 imagens e mostra memória, tempo e disco). Não toca o `ROOT`, o `.env`, o PM2 nem
o banco. A linha única para colar no Web SSH do nó, que grava o script conferindo o SHA-256 antes de rodar, está
com o Valdo, fora do repositório. Para apagar depois: `rm -rf ~/teste-chromium ~/teste-chromium.sh`.

Se o teste falhar no nó, os caminhos são: outro contêiner só para o render (custo a mais na conta) ou um render sem navegador
(`satori` com `resvg`, que entende só parte do CSS e pede reescrever os moldes). Nenhum dos dois foi avaliado.

### 5.5 O que o deploy vai precisar (arquivos do nó, que são do ambiente)

As cópias de referência dos arquivos do nó estão no repositório, em `deploy/saveincloud/` (`92ef44a`). O que vale é o arquivo do
nó: mudar a cópia não muda o servidor.

- Instalar o navegador uma vez, fora do `ROOT`, para o deploy não baixar de novo: `PLAYWRIGHT_BROWSERS_PATH` apontando para uma
  pasta em `/home/jelastic` e `npx playwright-core install chromium-headless-shell` no `deploy-pos.sh`.
- A mesma variável (e `LD_LIBRARY_PATH`, se o plano B for o caminho) no ambiente do `orquestrador` no `ecosystem.config.cjs`.
- Refazer o registro do webhook do bot com `allowed_updates=["message","callback_query"]`: hoje ele está só com `message`
  ([repasse-f6.md](repasse-f6.md) §2), e sem isso o clique no botão não chega.
- `GERAR_PROPOSTAS_AUTOMATICAMENTE=true` no `.env` do servidor, para a arte sair sem `/gerar`.
- Avisar o nome de toda variável nova: o `.env` do servidor só o Valdo altera.

## 6. Telegram

### 6.1 Envio

1. `sendMediaGroup` com os PNG, em `multipart/form-data`: o campo `media` é a lista em JSON
   (`{"type":"photo","media":"attach://s1"}`, …) e cada arquivo vai num campo com o nome citado. O álbum aceita de 2 a 10 itens: com
   2 slides está no mínimo, e um carrossel de 1 slide precisaria de `sendPhoto`.
2. O álbum não aceita botões. Logo em seguida, `sendMessage` com a legenda e
   `reply_markup.inline_keyboard = [[Aprovar, Ajustar, Descartar]]`.
3. `callback_data` curto (o limite é 64 bytes), com a ação, a ideia e a tentativa: por exemplo `ap:12:3`, `aj:12:3`, `de:12:3`.
4. Entrega por destino, com retomada, como hoje (`delivered_json`, `confirmarEnvio`): se o álbum foi e a mensagem dos botões falhou,
   a nova tentativa não pode repetir o álbum.

O Telegram recomprime as fotos do álbum. A prévia serve para aprovar; o arquivo de publicação é o PNG guardado no servidor.

### 6.2 Clique

- `lerTelegram` passa a ler também `callback_query` (o `id` do clique, o chat privado de `message.chat.id`, o `data`).
- O vínculo é resolvido pelo chat, como nas mensagens; só aprovador decide (`aindaAprovador`, `propostas.ts:63-69`).
- A decisão vale só para a versão exata: a tentativa do `callback_data` tem de ser a `attempt` atual e o `source_hash` tem de bater
  com a ideia, como o `/aprovar` de hoje confere (`propostas.ts:119-143`). Botão de versão antiga responde "proposta substituída".
- Clique repetido não grava duas vezes.
- Responder sempre com `answerCallbackQuery` (senão o botão fica girando) e tirar os botões da mensagem depois da decisão
  (`editMessageReplyMarkup`), deixando escrito o que foi decidido.

### 6.3 O que cada botão faz

| Botão | Efeito |
|---|---|
| **Aprovar** | grava a aprovação da versão exata (quem, quando, ideia, tentativa, `source_hash`) e o registro em `tb_decision_log` |
| **Ajustar** | grava o pedido de ajuste na versão exata e o bot pergunta o que mudar; a resposta do Valdo vira uma tentativa nova, gerada a partir do roteiro anterior e do pedido, com artes novas e novo pedido de aprovação |
| **Descartar** | grava o descarte da proposta naquela versão; a ideia continua `classificada` |

O ajuste por texto ou áudio é o passo `ARTE.E3.P2` da árvore. Como a decisão do Valdo é pedir uma modificação quando não gostar
(§1), o Ajustar só fica útil com o ajuste por texto entregue junto; o áudio pode vir depois.

**Revisto em 2026-12-31 (`SETES-MARKETING#14`)**: a recomendação abaixo não vale mais. O post aponta para a versão aprovada da arte e não
copia o conteúdo; `tb_approval` fica sem uso.

Recomendação para a etapa 3: na aprovação, criar o `tb_post` (roteiro em `script_json`, legenda em `caption`, `keyword`, `series`,
`version`) e a linha em `tb_approval` com `post_id` e `version`. É o que a publicação vai conferir (PUBLI.E2.P1.T2: só publica a
versão exata que foi aprovada).

## 7. Onde isto encaixa no código de hoje (recomendação)

Construir em cima do fluxo de propostas que já roda, sem processo novo no nó de 1 GiB:

- `propostas.ts`: o esquema das opções vira o roteiro de uma arte só; saem `chosen_option` A/B e o texto de `formatarPropostas`;
  entram os estados de ajuste e de descarte e as referências das artes por tentativa.
- `provedores.ts`: `gerarOpcoes` passa a pedir o roteiro e a aceitar o pedido de ajuste e a lista de recusas.
- `fila.ts`: `processarPropostas` ganha o render entre gerar e entregar, e a entrega passa a ser álbum e mensagem com botões.
- `telegram.ts` e `http.ts`: `sendMediaGroup`, teclado, `callback_query`, `answerCallbackQuery`, `editMessageReplyMarkup`.
- `captura/service.ts`: o clique chama o serviço de propostas; o comando `/aprovar … A|B` deixa de existir; `/gerar ID` continua.
- Migração nova para o que mudar em `tb_idea_proposal` e para o registro das artes.

O render roda no `orquestrador`, que já tem o canal do Telegram para enviar; o clique chega na `captura`, grava no banco, e o
`orquestrador` pega a tentativa nova na varredura de 2 segundos que já existe.

A árvore da governança descreve esta etapa como dois servidores MCP (`setes-arte-mcp` e `setes-mensageiro-mcp`) chamados por um
agente. É um desenho anterior ao fluxo de propostas. A escolha entre os dois é do Valdo e está aberta (§9, pergunta P-5 da árvore).

## 8. Testes que fecham a etapa

| Teste | Passo da árvore |
|---|---|
| Os templates leem os tokens: trocar uma cor ou uma fonte no token muda o HTML gerado | ARTE.E1.P1.T2 |
| Roteiro válido passa; cada limite do §4.2 e cada regra do §4.3 e do §4.4 recusa com o motivo; a segunda recusa leva a `falhou` | ARTE.E1.P1 e E2.P1 |
| O roteiro de exemplo gera um PNG de 1080×1350 por slide, com as fontes do projeto e sem rede | ARTE.E2.P1.T1 e T2 |
| Gancho de 5 linhas, linha de código larga e corpo comprido são recusados pelo render | ARTE.E2.P1.T2 |
| As chamadas do Telegram saem montadas certo: `sendMediaGroup` com os anexos, a mensagem com os três botões, o `callback_data` | ARTE.E3.P1.T1 |
| Cada clique grava a decisão na versão exata; clique em versão antiga, de quem não é aprovador ou repetido não grava | ARTE.E3.P1.T1 |
| No servidor, depois do deploy: o Valdo manda uma ideia, recebe o álbum e os três botões funcionam | conferência dele |

## 9. O que está aberto

| # | Ponto | De quem é |
|---|---|---|
| 1 | Construir em cima do fluxo de propostas (recomendado, §7) ou nos dois MCP da árvore | Valdo (P-5 da árvore; encosta na P-4). É a única que trava ARTE.E2 e ARTE.E3 |
| 2 | O teste do Chromium no nó (§5.4) | Valdo liga o ambiente e cola a linha no Web SSH |
| 3 | Ideia do pilar `projeto`: não há série de carrossel nesse pilar | Valdo (P-7 da árvore: criar a série, não gerar arte ou usar a série de Reel) |
| 4 | A tabela de palavra-chave por série do §4.4 e o caso WEB | Valdo confirma (P-6 da árvore) |
| 5 | Tamanho máximo da legenda, agora que o conteúdo mora nela (900 hoje) | Valdo (P-8 da árvore; recomendado 1.500) |
| 6 | A regra "5 a 7 slides" continua valendo para carrossel montado à mão? O da ideia 1 foi feito com 7 | Valdo |
| 7 | Nome e forma da tabela das artes, e se a aprovação cria o `tb_post` já nesta etapa | Rodrigo propõe; regra de nomes D-M20 a D-M23 |
| 8 | A divergência 38 × 44 caracteres em `tokens.json` (§4.2) | correção na identidade, junto com o código |

## 10. Referências

- Identidade: `docs/identidade-instagram/` no repositório (`README.md`, `tokens.json`, `tokens.css`, `moldes.css`, `moldes/`).
- Carrossel da ideia 1 feito à mão nesta identidade, com 7 slides (capa, texto, código, código, checklist, texto, final com a
  palavra PROMPT): está com o Valdo; peça a ele as imagens. Serve de referência visual da capa e do final.
- Ambiente e deploy: [repasse-f6.md](repasse-f6.md) e os arquivos de [`deploy/saveincloud/`](../deploy/saveincloud/).
