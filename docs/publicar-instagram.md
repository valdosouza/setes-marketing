# Publicar no Instagram

O aprovador publica a arte aprovada pelo Telegram, com o botão **Publicar agora**. Aprovar não publica. Nada vai ao ar sem esse segundo toque.

## Uso

1. Toque em **Aprovar** na arte. Com o Instagram ligado, o bot oferece **Publicar agora**.
2. Toque em **Publicar agora**. O bot avisa quando o post estiver no ar e manda o link.
3. Para uma arte aprovada antes, ou se a mensagem se perdeu, mande `/publicar ID`. O comando só mostra o botão.

Se falhar, o bot diz o motivo e oferece o botão de novo. Repetir não duplica o post.

## Ligar a conta

Passos do dono da conta, pelo login unificado da Meta. A tela pode mudar: vale a [documentação dela](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started).

1. No Instagram, confira se a conta é profissional (Empresa ou Criador de conteúdo).
2. Use um perfil do Facebook que administre o portfólio empresarial, sem restrição e com verificação em duas etapas, se o portfólio exigir.
3. Em [developers.facebook.com/apps](https://developers.facebook.com/apps), crie um app com o caso de uso **Gerenciar mensagens e conteúdo no Instagram** e conecte-o ao portfólio. Sem portfólio, a Meta não abre a configuração.
4. Em **Configuração da API com login unificado**, crie uma configuração com `instagram_basic` e `instagram_content_publish`. Prefira o token de sistema que não expira. A conta do Instagram precisa pertencer ao mesmo portfólio.
5. Em **Gerar tokens de acesso**, convide a conta como testadora, aceite o convite no Instagram e gere o token. Ele aparece uma vez só.
6. Trate o token como senha: não mande por mensagem e não coloque em arquivo do repositório.

O app fica em desenvolvimento, com acesso padrão. Pela documentação, isso atende contas com função no app. Conta de outro cliente exige análise do app.

## Ligar no servidor

1. No `.env` do servidor, inclua `PUBLICACAO_URL` com a origem HTTPS da captura, sem caminho, e `INSTAGRAM_ACCESS_TOKEN` com o token. `MASTER_KEY` precisa existir.
2. O [deploy-pos.sh](../deploy/saveincloud/deploy-pos.sh) guarda o token cifrado no banco quando ainda não há conexão ativa. A cópia do nó é trocada à mão e precisa ter esse trecho.
3. Depois da mensagem `Instagram ligado: @conta` no `hooks.log`, apague `INSTAGRAM_ACCESS_TOKEN` do `.env`.

Numa máquina com terminal, `pnpm admin tenant:instagram --slug setes` pede o token sem mostrá-lo. Se o token der acesso a mais de uma conta, informe `--conta USUARIO`.

O worker confere a autorização no início e a cada seis horas. Ele não renova o token: se a Meta emitir um com prazo, será preciso gerar outro. Se ela recusar a autorização ou a conta deixar de estar liberada, a conexão é desligada e os aprovadores são avisados. Gere outro token e repita os passos acima.

## Como funciona

- O pedido fica em `tb_idea_carousel_publication`, com uma linha por versão da arte. Só a confirmação do Instagram muda o estado para `publicada`. A ideia passa a `usada` e o post da semana ligado àquela versão passa a `publicado`.
- O worker confere o hash do PNG aprovado, converte para JPEG e expõe as duas imagens em `/publico/<nome sorteado>.jpg`. Elas são apagadas assim que a Meta termina de buscar, e a captura recusa as que tiverem mais de uma hora.
- Antes de repetir um envio, o worker consulta o anterior. Se consta publicado, só registra e avisa. Um envio novo só é preparado quando a Meta informa que o anterior venceu ou falhou.
- O token não aparece em log nem em mensagem de erro.

## Limites

- Só carrossel de arte aprovada. Horário marcado, métricas e Reels são etapas seguintes.
- Se o post sair e a Meta não o devolver na lista recente, o aviso chega sem o link.
- Os testes usam um Instagram simulado. A publicação real ainda não foi provada.
