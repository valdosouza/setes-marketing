# Slide de texto

Slide de conteúdo do carrossel, 1080×1350, no tema `claro`: uma ideia, com título e um parágrafo curto.

**Quem monta fornece:** a série, o título de até 8 palavras, o corpo de até 30 palavras e a posição do slide ("2/6").

- Título em `titulo`, corpo em `corpo` na cor `ink-body`. O bloco fica centrado na altura entre o selo e o rodapé.
- Uma ideia por slide. Se o texto pede "e também", é outro slide.
- O corpo é uma frase com fato concreto: o que o sistema faz, o que a regra exige, o que mudou.
- Não reduza a fonte para caber: corte palavras.

```html
<article class="arte" data-theme="claro" data-pilar="produto">
  <div class="arte__conteudo">
    <span class="selo">Funciona assim</span>
    <div class="barra"></div>
    <h2 class="titulo arte__titulo">Conte pelos corredores da loja</h2>
    <p class="corpo arte__corpo">O app Android da Setes lê o código de barras, mostra o saldo e grava a contagem direto no sistema.</p>
  </div>
  <footer class="arte__rodape">
    <img src="setes-simbolo.png" alt="">
    <span class="apoio">@webmastersetes</span>
    <span class="apoio arte__pagina">2/6</span>
    <span class="apoio arte__segue">arrasta →</span>
  </footer>
</article>
```
