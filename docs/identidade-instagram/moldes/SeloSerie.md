# Selo da série

Selo com o nome da série, na cor do pilar: aparece no alto de toda arte e é o que diz ao seguidor de qual série é o post.

**Quem monta fornece:** o nome da série, exatamente como está cadastrado, e o pilar em `data-pilar` (na arte ou no próprio selo).

- Texto em `selo`, em maiúsculas, numa linha só. Fundo `--accent`, texto `on-accent`, altura `selo-altura`, cantos `raio-selo`.
- O nome não é abreviado nem trocado por apelido: "Reforma em 60 segundos", não "Reforma 60s".
- As duas séries de um pilar têm a mesma cor; o nome escrito é o que as separa. O selo nunca sai da arte.
- Um selo por arte, sempre no canto superior esquerdo da área de conteúdo.

| Série | `data-pilar` |
| --- | --- |
| Pílula de IA, Prompt da semana | `ia` |
| Reforma em 60 segundos, Nota sem susto | `fiscal` |
| Um dia na loja, Funciona assim | `produto` |
| Diário da migração, Legado com IA | `bastidores` |
| Do zero ao contrato | `projeto` |

```html
<span class="selo" data-pilar="fiscal">Nota sem susto</span>
```
