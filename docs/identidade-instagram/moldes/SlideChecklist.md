# Slide de checklist

Slide de lista conferida, 1080×1350, no tema `claro`: um título e de 3 a 5 itens curtos, cada um com o marcador de visto na cor do pilar.

**Quem monta fornece:** a série, o título e os itens, cada um com até 5 palavras.

- Itens em `corpo`, começando todos pela mesma classe de palavra (todos substantivos ou todos verbos).
- Menos de 3 itens vira slide de texto; mais de 5 vira dois slides.
- O visto é o único ícone do sistema. Não troque por emoji nem por outro desenho.
- Sem ponto final nos itens.

```html
<ul class="lista">
  <li>
    <span class="lista__marca"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
    <span class="corpo">Cadastro do cliente</span>
  </li>
</ul>
```

A lista entra em `.arte__conteudo` depois do título, no mesmo molde do slide de texto.
