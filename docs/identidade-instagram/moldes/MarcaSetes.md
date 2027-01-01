# Marca

As três aplicações da marca nas artes: a marca completa sobre o cartão branco, o símbolo no rodapé e a imagem de perfil.

**Quem monta fornece:** nada além de escolher a aplicação; os arquivos são os da pasta `logos/` e não mudam de uma arte para outra.

- **Marca completa** (`setes-marca.png`): só dentro de `.marca-cartao`, o cartão `logo-card` com cantos `raio-marca`, com `marca-altura` de 136 px. Uma vez por carrossel, na assinatura do slide final.
- **Símbolo** (`setes-simbolo.png`): no rodapé e na linha de assinatura da capa de Reel, com `simbolo-rodape` de 76 px, sempre seguido de `@webmastersetes`.
- **Perfil** (`setes-perfil.png`): o símbolo sobre branco, para a foto do perfil. Não entra em arte.
- A marca completa não vai direto sobre o fundo `marinho`, sobre foto nem sobre a cor de destaque: o texto "gestão computacional" é preto e desaparece.
- Não recolorir, não esticar, não aplicar sombra nem contorno.

```html
<div class="marca-cartao"><img src="setes-marca.png" alt="Setes gestão computacional"></div>
```
