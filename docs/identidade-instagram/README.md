# Identidade das artes do Instagram da Setes

Referência visual para a etapa de artes: cores, fontes, medidas, os moldes de cada tipo de arte e as regras de uso. Aprovada pelo Valdo em 06/12/2026.

| Arquivo | O que é |
| --- | --- |
| `galeria.html` | Abra no navegador para ver todos os moldes |
| `tokens.json` | Cores nos temas claro e marinho, tipografia, espaços, raios e medidas, cada um com a nota de uso |
| `tokens.css` | Os mesmos valores como variáveis CSS e classes de texto; é o que as páginas carregam |
| `carrossel.css` | O desenho do carrossel automático de cinco slides |
| `moldes.css` | A folha de estilo dos moldes |
| `moldes/` | Para cada molde, um exemplo em HTML e as regras em Markdown |
| `exemplo-tamanho-real.html` | Uma capa de carrossel em 1080×1350, sem redução |
| `logos/` | Os três arquivos da marca e as regras de uso |

`tokens.json` e `tokens.css` dizem a mesma coisa: ao mudar um valor, mude nos dois.

Identidade das artes do Instagram da Setes (@webmastersetes): carrosséis de 1080×1350 e capas de Reels de 1080×1920. Cada arte é uma página HTML montada com os moldes daqui e exportada em PNG. Quem monta fornece só o texto, a série e, quando houver, uma tela ou um trecho de código.

## Voz e conteúdo

Quem fala é o Valdo, em primeira pessoa, direto, para lojista, software house e desenvolvedor.

- **Um exemplo concreto por post.** "O app lê o código de barras e grava a contagem" em vez de "tecnologia que transforma a sua gestão".
- **Gancho de até 8 palavras** na capa: "Contagem de estoque sem planilha", "O que conferir antes de emitir", "A IA erra menos com contexto".
- **Uma ideia por slide.** Título de até 8 palavras e corpo de até 30.
- **Frase normal, sem caixa alta.** Só o selo da série e a palavra-chave de DM vão em maiúsculas.
- **Sem promessa vazia**: nada de "revolucione o seu negócio", "solução completa", "o futuro chegou".
- **Chamada única no fim**: uma pergunta e uma palavra-chave de DM já cadastrada (NOTA, DEMO, LEGADO, PROMPT, PROJETO, WEB).
- Sem emoji na arte. Emoji, se houver, fica na legenda.

## Formatos

| Formato | Medida | Regra |
| --- | --- | --- |
| Carrossel | 1080×1350 (`arte-largura` × `carrossel-altura`) | 5 a 7 slides: capa, conteúdo, final |
| Capa de Reel | 1080×1920 (`reel-altura`) | Tudo o que importa dentro da área central de 1350 px (`reel-area-central`), que é o que aparece no grid |
| Story | 1080×1920 | Deixe `story-livre` (250 px) sem conteúdo no topo e na base |

Em qualquer formato, nada de texto nem de marca a menos de `margem-segura` (80 px) da borda.

## Cor

São dois temas, escolhidos por `data-theme` na arte:

- **`marinho`** para a capa do carrossel, o slide final e a capa de Reel. Fundo `ground` azul-marinho, texto `ink` branco. É o que para o dedo no feed.
- **`claro`** para os slides de conteúdo. Fundo `ground` claro, título em `ink`, texto corrido em `ink-body`. É o que se lê sem esforço.

A cor de destaque (`--accent`) vem do pilar da série e aparece em quatro lugares, sempre os mesmos: o selo, a barra, o trecho destacado do gancho e a palavra-chave. Uma arte usa uma só cor de destaque.

| Série | Pilar | Formato | Cor de destaque |
| --- | --- | --- | --- |
| Pílula de IA | IA no mundo real | Reel | `accent-ia` (azul) |
| Prompt da semana | IA no mundo real | Carrossel | `accent-ia` (azul) |
| Reforma em 60 segundos | Reforma tributária e fiscal | Reel | `accent-fiscal` (laranja) |
| Nota sem susto | Reforma tributária e fiscal | Carrossel | `accent-fiscal` (laranja) |
| Um dia na loja | Produto em ação | Reel | `accent-produto` (verde) |
| Funciona assim | Produto em ação | Carrossel | `accent-produto` (verde) |
| Diário da migração | Bastidores da modernização | Reel | `accent-bastidores` (roxo) |
| Legado com IA | Bastidores da modernização | Carrossel | `accent-bastidores` (roxo) |
| Do zero ao contrato | Projeto do zero | Reel | `accent-projeto` (ocre) |

As duas séries de um pilar dividem a cor; o que as distingue é o nome escrito no selo. Por isso o selo nunca sai da arte e a cor nunca é o único sinal.

Texto sobre a cor de destaque usa `on-accent`. Texto sobre o rodapé (`footer`) usa `on-footer`. Bordas e divisórias usam `rule`. Todos esses pares passam de 4,5:1 de contraste nos dois temas; não crie par novo fora deles.

`brand-navy`, `brand-blue` e `brand-green` são as cores do produto (Gestão 2027), aqui só como referência de origem. `logo-green` e `logo-blue` são as tintas da marca, para conferência; não use nenhuma das duas em texto.

## Tipografia

Três famílias, todas do Google Fonts:

- **Roboto Condensed** (`font-display`), pesos 700 e 800: gancho, título, palavra-chave, selo.
- **Roboto** (`font-sans`), pesos 400 e 500: corpo e apoio.
- **Roboto Mono** (`font-mono`), peso 400: código e prompt dentro da janela.

| Estilo | Tamanho | Onde |
| --- | --- | --- |
| `gancho-reel` | 128 px | Gancho da capa de Reel |
| `gancho` | 112 px | Gancho da capa de carrossel |
| `palavra-chave` | 104 px | Palavra de DM no slide final |
| `titulo` | 72 px | Título dos slides |
| `corpo` | 40 px | Texto corrido e itens de checklist |
| `codigo` | 32 px | Código e prompt na janela |
| `apoio` | 30 px | Rodapé, assinatura, rótulo da janela |
| `selo` | 28 px | Nome da série no selo, em maiúsculas |

Texto de leitura nunca abaixo de 36 px: `corpo` é o piso. `codigo`, `apoio` e `selo` são rótulos curtos, não texto corrido. Se o texto não cabe, corte palavras; não reduza a fonte.

## Marca

- **No rodapé vai o símbolo** (o "7" no círculo), com `simbolo-rodape` de 76 px, ao lado de `@webmastersetes`.
- **A marca completa** (símbolo, "SETES" e "gestão computacional") só aparece sobre o cartão branco `logo-card`, com cantos `raio-marca`. O texto "gestão computacional" é preto e some em fundo escuro; por isso a marca nunca vai direto sobre o `marinho` nem sobre foto.
- A marca completa entra uma vez por carrossel, na assinatura do slide final, com `marca-altura` de 136 px.
- Não recolorir, não esticar, não aplicar sombra nem contorno, não recortar o símbolo de dentro da marca completa: use o arquivo do símbolo.
- A imagem de perfil é o símbolo sobre fundo branco.

## Espaço e forma

- `margem-segura` (80 px) em volta de todo o conteúdo.
- `respiro` (48 px) entre blocos; `respiro-curto` (24 px) entre um título e o texto dele.
- O rodapé é uma faixa de `faixa-rodape` (132 px) em `footer`, com o símbolo, `@webmastersetes`, a página ("2/6") e "arrasta →".
- Cantos: `raio-selo` no selo, `raio-janela` na janela, `raio-marcador` no marcador de checklist, `raio-barra` na barra. Fotos e telas ficam dentro da janela, nunca soltas.
- Sem degradê, sem sombra, sem ícone decorativo. O único ícone é o visto do checklist.

## Telas, código e imagens

- Código, prompt e tela do sistema vão sempre na **moldura de janela**, com o rótulo dizendo o que é ("prompt", "Delphi", "Gestão 2027").
- Tela do ERP só da cópia mascarada, nunca da base de um cliente: sem nome, CNPJ, preço ou produto reais.
- Sem logo de terceiros (adquirentes, lojas de aplicativo, marcas de cliente) e sem foto de pessoa sem autorização por escrito.
- Código em até 8 linhas de até 38 caracteres. Mais que isso vira dois slides.

## Carrossel automático

O bot monta cinco slides com `carrossel.css`, a pedido de Valdo em 2027-01-01. Cores, fontes e marca são as desta página. O que muda em relação aos moldes:

- **Assunto:** cada pilar tem cenário, formas e jeito de falar próprios. Selo, numeração, rodapé, fontes e final são iguais em todos, para a Setes ser reconhecida.

| Pilar | Cenário | Lista e comparação | Jeito de falar |
| --- | --- | --- | --- |
| `ia` | Conversa: balões e rede de pontos, azul | Balões alternados | Um conceito, um exemplo real e um erro comum |
| `produto` | Fachada de loja: toldo, vitrine e balcão, verde | Etiquetas | Com o dono da loja, sem termo técnico |
| `fiscal` | Cupom: papel serrilhado e tracejado, laranja | Linhas de cupom | Com calma: o que olhar e onde corrigir |
| `bastidores` | Tela de código: barra de janela e calha, roxo | Linhas marcadas na lateral | De desenvolvedor para desenvolvedor |
| `projeto` | Planta técnica: grade e moldura, amarelo | Etapas numeradas | Escopo, preço, entrega e teste, em passos |

- **Capa:** gancho e figura do tema dentro do cenário do pilar. São 17 figuras planas, em `apps/captura/src/figuras.ts`, entre elas as dos segmentos (doces, pizza, oficina, mercado e caminhão).
- **Conteúdo:** três slides numerados. O segundo leva a cor do pilar no fundo inteiro. Os tipos são texto, lista de 3 ou 4 itens, comparação ("Em vez de" e "Faça assim", com xis e visto, ou dois rótulos do próprio texto, como "Antes" e "Hoje", sem os sinais) e prompt.
- **Final:** pergunta e palavra-chave num balão de conversa, com a marca completa no cartão branco.
- **Rodapé:** símbolo, `@webmastersetes`, trilha de posição e seta, sem faixa.
- **Texto longo:** a capa tem um tamanho intermediário, e qualquer slide tem um menor, com leitura nunca abaixo de 40 px. Se ainda não couber, a arte é recusada.

Os moldes abaixo seguem valendo para carrossel montado à mão e para Reels.

## Montagem do carrossel

1. **Capa** (`marinho`): selo, gancho, barra. Sem número de página.
2. **Slides de conteúdo** (`claro`): texto, janela ou checklist, um tipo por slide, numerados ("2/6").
3. **Final** (`marinho`, sem rodapé): pergunta, palavra-chave de DM e assinatura "Valdo, da Setes · @webmastersetes" com a marca completa.

"arrasta →" aparece do primeiro ao penúltimo slide. O selo da série aparece em todos.

## Como montar uma arte

Carregue `tokens.css`, depois `moldes.css`, e as três famílias do Google Fonts. A arte é um `article` com o tema e o pilar; os filhos seguem o molde de cada componente.

```html
<article class="arte" data-theme="marinho" data-pilar="produto">
  <div class="arte__conteudo">
    <span class="selo">Funciona assim</span>
    <h1 class="gancho arte__gancho">Contagem de estoque <span class="destaque">sem planilha</span></h1>
    <div class="barra"></div>
  </div>
  <footer class="arte__rodape">
    <img src="logos/setes-simbolo.png" alt="">
    <span class="apoio">@webmastersetes</span>
    <span class="apoio arte__segue">arrasta →</span>
  </footer>
</article>
```

`data-pilar` aceita `ia`, `fiscal`, `produto`, `bastidores` e `projeto`. A arte tem a medida real em px; exporte o `article` em PNG sem redimensionar.

Nas prévias da pasta `moldes/` a arte aparece dentro de uma moldura `.palco`, reduzida por `transform: scale()`. Essa moldura só existe para mostrar; a página que vira PNG leva só o `article`, como em `exemplo-tamanho-real.html`.

Os nomes das séries e os ids dos pilares são os do cadastro do cliente (`config.series` e `config.pilares`, em `db/seeds/tenant-setes.json`): o texto do selo é o `nome` da série e o `data-pilar` é o `pilar_id` dela. As palavras-chave de DM são as de `config.palavras_chave`.

As páginas carregam as três famílias pelo Google Fonts, pela internet. Para gerar as artes sem depender de rede, os arquivos das fontes precisam ficar junto do projeto.
