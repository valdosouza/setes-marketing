# Capa de carrossel

Primeiro slide do carrossel, 1080×1350, no tema `marinho`: o selo da série no alto e o gancho na base, com a barra na cor do pilar.

**Quem monta fornece:** a série (texto do selo e `data-pilar`), o gancho de até 8 palavras e qual trecho dele vai em destaque.

- O gancho usa o estilo `gancho` e fica ancorado embaixo; quebre em no máximo 4 linhas.
- Destaque (`.destaque`) em um trecho só, de preferência o fim da frase: "Contagem de estoque **sem planilha**".
- Rodapé com o símbolo, `@webmastersetes` e "arrasta →". A capa não leva número de página.
- Sem foto e sem tela na capa: ela é só texto.

```html
<article class="arte" data-theme="marinho" data-pilar="fiscal">
  <div class="arte__conteudo">
    <span class="selo">Nota sem susto</span>
    <h1 class="gancho arte__gancho">O que conferir <span class="destaque">antes de emitir</span></h1>
    <div class="barra"></div>
  </div>
  <footer class="arte__rodape">
    <img src="setes-simbolo.png" alt="">
    <span class="apoio">@webmastersetes</span>
    <span class="apoio arte__segue">arrasta →</span>
  </footer>
</article>
```
