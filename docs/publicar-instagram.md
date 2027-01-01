# Publicar no Instagram

O aprovador publica a arte aprovada pelo Telegram, com o botão **Publicar agora**. Aprovar não publica. Nada vai ao ar sem esse segundo toque.

## Uso

1. Toque em **Aprovar** na arte. Com o Instagram ligado, o bot oferece **Publicar agora**.
2. Toque em **Publicar agora**. O bot avisa quando o post estiver no ar e manda o link.
3. Para uma arte aprovada antes, ou se a mensagem se perdeu, mande `/publicar ID`. O comando só mostra o botão.

Se falhar, o bot diz o motivo e oferece o botão de novo. Repetir não duplica o post.

## Ligar a conta

Passos do dono da conta. A tela da Meta pode mudar: vale a [documentação dela](https://developers.facebook.com/documentation/instagram-platform/create-an-instagram-app).

1. No Instagram, confira se a conta é profissional (Empresa ou Criador de conteúdo) e pública.
2. Em [developers.facebook.com/apps](https://developers.facebook.com/apps), crie um app: caso de uso **Outro**, tipo **Empresa**.
3. No painel do app, adicione o produto **Instagram** e abra a configuração da API com login do Instagram.
4. Adicione a conta, clique em **Gerar token**, entre no Instagram e autorize. As permissões necessárias são `instagram_business_basic` e `instagram_business_content_publish`.
5. Copie o token. Ele é uma senha: não mande por mensagem e não coloque em arquivo do repositório.

O app fica em desenvolvimento, com acesso padrão. Pela documentação da Meta, isso basta para a própria conta. Conta de outro cliente exige análise do app.

## Ligar no servidor

1. No `.env` do servidor, inclua `PUBLICACAO_URL` com a origem HTTPS da captura, sem caminho, e `INSTAGRAM_ACCESS_TOKEN` com o token. `MASTER_KEY` precisa existir.
2. O [deploy-pos.sh](../deploy/saveincloud/deploy-pos.sh) guarda o token cifrado no banco quando ainda não há conexão ativa. A cópia do nó é trocada à mão e precisa ter esse trecho.
3. Depois da mensagem `Instagram ligado: @conta` no `hooks.log`, apague `INSTAGRAM_ACCESS_TOKEN` do `.env`.

Numa máquina com terminal, `pnpm admin tenant:instagram --slug setes` pede o token sem mostrá-lo.

O token vale 60 dias e o worker o renova quando faltam 30. Se a Meta recusar a autorização, a conexão é desligada e os aprovadores são avisados. Gere outro token e repita os passos acima.

## Como funciona

- O pedido fica em `tb_idea_carousel_publication`, com uma linha por versão da arte. Só a confirmação do Instagram muda o estado para `publicada`. A ideia passa a `usada` e o post da semana ligado àquela versão passa a `publicado`.
- O worker confere o hash do PNG aprovado, converte para JPEG e expõe as duas imagens em `/publico/<nome sorteado>.jpg`. Elas são apagadas assim que a Meta termina de buscar, e a captura recusa as que tiverem mais de uma hora.
- Antes de repetir um envio, o worker consulta o anterior. Se consta publicado, só registra e avisa. Um envio novo só é preparado quando a Meta informa que o anterior venceu ou falhou.
- O token não aparece em log nem em mensagem de erro.

## Limites

- Só carrossel de arte aprovada. Horário marcado, métricas e Reels são etapas seguintes.
- Se o post sair e a Meta não o devolver na lista recente, o aviso chega sem o link.
- Os testes usam um Instagram simulado. A publicação real ainda não foi provada.
