# Slide de código ou tela

Slide com moldura de janela, 1080×1350: mostra um prompt, um trecho de código ou uma tela do sistema, com um título em cima.

**Quem monta fornece:** a série, o título, o rótulo da janela ("prompt", "Delphi", "Gestão 2027") e o conteúdo: texto em fonte monoespaçada ou a imagem da tela.

- Texto vai em `<pre class="codigo janela__corpo">`, com as quebras de linha já feitas: até 8 linhas de até 38 caracteres.
- Tela vai em `<img class="janela__tela">` no lugar do `pre`, ocupando a largura da janela.
- Tela do ERP só da cópia mascarada: nenhum nome, CNPJ, preço ou produto de cliente.
- Funciona nos dois temas; use `claro` no meio do carrossel e `marinho` só se o slide anterior e o seguinte também forem.
- O prompt aparece como o leitor vai copiar: sem reticências, sem "etc.".

```html
<article class="arte" data-theme="claro" data-pilar="ia">
  <div class="arte__conteudo">
    <span class="selo">Prompt da semana</span>
    <div class="barra"></div>
    <h2 class="titulo arte__titulo">Peça o risco antes do código</h2>
    <div class="janela">
      <div class="janela__barra"><i></i><i></i><i></i><span class="apoio">prompt</span></div>
      <pre class="codigo janela__corpo">Você é revisor de código Delphi.
Leia a unit abaixo e liste, por ordem
de risco, o que pode quebrar na
migração para a web.
Não escreva código ainda.</pre>
    </div>
  </div>
  <footer class="arte__rodape">
    <img src="setes-simbolo.png" alt="">
    <span class="apoio">@webmastersetes</span>
    <span class="apoio arte__pagina">3/5</span>
    <span class="apoio arte__segue">arrasta →</span>
  </footer>
</article>
```
