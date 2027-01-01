# Capa de Reel

Capa de Reel, 1080×1920, no tema `marinho`: selo, gancho, barra e a linha com o símbolo e `@webmastersetes`, tudo dentro da área central de 1080×1350 que aparece no grid do perfil.

**Quem monta fornece:** a série (texto do selo e `data-pilar`), o gancho de até 8 palavras e o trecho em destaque.

- O gancho usa `gancho-reel` e quebra em no máximo 3 linhas.
- Acima e abaixo da área central fica só o fundo `ground`: no feed do Reels essas faixas somem sob a interface do Instagram, e no grid elas são cortadas.
- A capa não tem faixa de rodapé; a assinatura é a linha `.arte__marca-linha`, dentro da área central.
- Sem foto de pessoa nem quadro do vídeo: a capa é texto, igual à do carrossel, para o grid ficar uniforme.
- As linhas tracejadas da prévia só mostram o corte do grid; não fazem parte da arte.

```html
<article class="arte arte--reel" data-theme="marinho" data-pilar="ia">
  <div class="arte__conteudo">
    <span class="selo">Pílula de IA</span>
    <h1 class="gancho-reel arte__gancho">A IA erra menos <span class="destaque">com contexto</span></h1>
    <div class="barra"></div>
    <div class="arte__marca-linha">
      <img src="setes-simbolo.png" alt="">
      <span class="apoio">@webmastersetes</span>
    </div>
  </div>
</article>
```
