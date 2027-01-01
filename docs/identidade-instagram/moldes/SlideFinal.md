# Slide final

Último slide do carrossel, 1080×1350, no tema `marinho` e sem rodapé: a pergunta, a palavra-chave de DM e a assinatura com a marca completa.

**Quem monta fornece:** a série, a pergunta de até 8 palavras e a palavra-chave, que precisa ser uma das cadastradas (NOTA, DEMO, LEGADO, PROMPT, PROJETO, WEB).

- Uma chamada só. Não some "siga", "salve" e "comente" à palavra-chave.
- A palavra-chave vai em `palavra-chave`, na cor do pilar, em maiúsculas, sozinha na linha.
- A assinatura é fixa: marca completa sobre o cartão branco, "Valdo, da Setes" e "@webmastersetes".
- Use a classe `arte--sem-rodape`: aqui a marca completa substitui a faixa do rodapé, e não há "arrasta →".

```html
<article class="arte arte--sem-rodape" data-theme="marinho" data-pilar="produto">
  <div class="arte__conteudo">
    <span class="selo">Funciona assim</span>
    <div class="barra"></div>
    <h2 class="titulo arte__titulo">Quer ver funcionando na sua loja?</h2>
    <p class="corpo arte__corpo">Mande no direct a palavra</p>
    <p class="palavra-chave arte__chave">DEMO</p>
    <div class="arte__assinatura">
      <div class="marca-cartao"><img src="setes-marca.png" alt="Setes gestão computacional"></div>
      <div><p class="apoio">Valdo, da Setes</p><p class="apoio">@webmastersetes</p></div>
    </div>
  </div>
</article>
```
