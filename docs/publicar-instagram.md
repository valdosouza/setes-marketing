# Publicar no Instagram

O aprovador publica a arte aprovada pelo Telegram, com o botão **Publicar agora**. Aprovar não publica na hora. A exceção é a arte que já tem dia na [agenda](agenda.md): a mensagem informa a data, e aprovar autoriza a saída nela.

## Uso

1. Toque em **Aprovar** na arte. Com o Instagram ligado, o bot oferece **Publicar agora**.
2. Toque em **Publicar agora**. O bot avisa quando o post estiver no ar e manda o link.
3. Para uma arte aprovada antes, ou se a mensagem se perdeu, mande `/publicar ID`. O comando só mostra o botão.

Se falhar, o bot diz o motivo e oferece o botão de novo. Repetir não duplica o post.

## Ligar a conta

Passos do dono da conta, pelo login do Facebook. A Meta chama essa configuração de obsoleta, mas informa que funciona. A tela pode mudar: vale a [documentação dela](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/get-started).

1. No Instagram, confira se a conta é profissional (Empresa ou Criador de conteúdo).
2. No Facebook, mude para a Página do cliente e ligue o Instagram em **Configurações**, **Contas vinculadas**.
3. Em [developers.facebook.com/apps](https://developers.facebook.com/apps), crie um app com o caso de uso **Gerenciar mensagens e conteúdo no Instagram**. Em **Configuração da API com login do Facebook**, acrescente as permissões de conteúdo.
4. No [Explorador da Graph API](https://developers.facebook.com/tools/explorer/), escolha o app e as permissões `instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement` e `business_management`. Gere o token com um perfil que administre o app e a Página.
5. Abra o token no [Depurador de token de acesso](https://developers.facebook.com/tools/debug/accesstoken/) e use **Estender token de acesso**. O token novo dura cerca de 60 dias, e é ele que vai para o servidor.
6. Trate o token como senha: não mande por mensagem e não coloque em arquivo do repositório.

O comando troca esse token pelo da Página, que não tem prazo, e só guarda o da Página. Um token não estendido é recusado. A chave secreta do app não é usada.

## Ligar no servidor

1. No `.env` do servidor, inclua `PUBLICACAO_URL` com a origem HTTPS da captura, sem caminho, e `INSTAGRAM_ACCESS_TOKEN` com o token. `MASTER_KEY` precisa existir.
2. O [deploy-pos.sh](../deploy/saveincloud/deploy-pos.sh) guarda o token cifrado no banco quando ainda não há conexão ativa. A cópia do nó é trocada à mão e precisa ter esse trecho.
3. Depois da mensagem `Instagram ligado: @conta` no `hooks.log`, apague `INSTAGRAM_ACCESS_TOKEN` do `.env`.

Numa máquina com terminal, `pnpm admin tenant:instagram --slug setes` pede o token sem mostrá-lo. Se o token der acesso a mais de uma conta, informe `--conta USUARIO`.

O worker confere a autorização no início e a cada seis horas. Mesmo sem prazo, a Meta pode cancelar o token, por exemplo se a pessoa perder a função na Página. Se ela recusar a autorização ou a conta deixar de estar ligada à Página, a conexão é desligada e os aprovadores são avisados. Gere outro token e repita os passos acima.

## Como funciona

- O pedido fica em `tb_idea_carousel_publication`, com uma linha por versão da arte. Só a confirmação do Instagram muda o estado para `publicada`. A ideia passa a `usada` e o post da semana ligado àquela versão passa a `publicado`.
- O worker confere o hash do PNG aprovado, converte para JPEG e expõe as imagens em `/publico/<nome sorteado>.jpg`. Elas são apagadas assim que a Meta termina de buscar, e a captura recusa as que tiverem mais de uma hora.
- Antes de repetir um envio, o worker consulta o anterior. Se consta publicado, só registra e avisa. Um envio novo só é preparado quando a Meta informa que o anterior venceu ou falhou.
- O token não aparece em log nem em mensagem de erro.

## Limites

- Só carrossel de arte aprovada. O horário marcado está na [agenda](agenda.md). Métricas e Reels são etapas seguintes.
- Se o post sair e a Meta não o devolver na lista recente, o aviso chega sem o link.
- Os testes usam um Instagram simulado. A publicação real foi provada em 2027-01-01: Valdo publicou pelo bot em `@webmastersetes`, com o app ainda não publicado na Meta, e informou que todos conseguem ver o post.
