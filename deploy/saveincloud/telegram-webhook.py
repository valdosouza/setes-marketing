# setes-marketing na SaveInCloud: confere ou troca o webhook do bot do Telegram.
# Mora no nó Node.js em /home/jelastic/telegram-webhook.py. Não contém segredo e não mostra nenhum:
# lê o TELEGRAM_BOT_TOKEN e o TELEGRAM_WEBHOOK_SECRET do .env do servidor e imprime só o endereço, a fila e o último erro.
#   python3 ~/telegram-webhook.py            -> só confere (getWebhookInfo)
#   python3 ~/telegram-webhook.py trocar     -> aponta o webhook para o servidor (setWebhook) e confere
#   python3 ~/telegram-webhook.py trocar descartar -> idem, descartando as mensagens que estavam na fila do Telegram
# Ver deploy-github-saveincloud.md.
import json
import sys
import urllib.error
import urllib.parse
import urllib.request

ENV = '/home/jelastic/.env.saveincloud'
URL = 'https://setes-marketing.sp1.br.saveincloud.net.br/telegram/webhook'

env = {}
with open(ENV, encoding='utf-8') as arquivo:
    for linha in arquivo:
        linha = linha.strip()
        if not linha or linha.startswith('#') or '=' not in linha:
            continue
        chave, valor = linha.split('=', 1)
        valor = valor.strip()
        if len(valor) >= 2 and valor[0] == valor[-1] and valor[0] in '"\'':
            valor = valor[1:-1]
        env[chave.strip()] = valor

token = env.get('TELEGRAM_BOT_TOKEN', '')
segredo = env.get('TELEGRAM_WEBHOOK_SECRET', '')
if not token or not segredo:
    print('falta TELEGRAM_BOT_TOKEN ou TELEGRAM_WEBHOOK_SECRET no .env; nada foi feito')
    sys.exit(1)


def chamar(metodo, dados=None):
    corpo = urllib.parse.urlencode(dados).encode() if dados else None
    pedido = urllib.request.Request('https://api.telegram.org/bot' + token + '/' + metodo, data=corpo)
    try:
        with urllib.request.urlopen(pedido, timeout=20) as resposta:
            return json.load(resposta)
    except urllib.error.HTTPError as erro:
        return {'ok': False, 'description': 'HTTP ' + str(erro.code)}
    except Exception as erro:  # rede: não imprime a URL, que leva o token
        return {'ok': False, 'description': type(erro).__name__}


args = sys.argv[1:]
if args[:1] == ['trocar']:
    dados = {'url': URL, 'secret_token': segredo, 'allowed_updates': json.dumps(['message', 'callback_query'])}
    if 'descartar' in args:
        dados['drop_pending_updates'] = 'true'
    r = chamar('setWebhook', dados)
    print('setWebhook:', r.get('ok'), r.get('description', ''))

bot = chamar('getMe').get('result', {})
print('bot:', bot.get('username', '?'))
info = chamar('getWebhookInfo')
if not info.get('ok'):
    print('getWebhookInfo falhou:', info.get('description', ''))
    sys.exit(1)
i = info.get('result', {})
partes = urllib.parse.urlsplit(i.get('url', ''))
print('url:', (partes.scheme + '://' + partes.netloc + partes.path) if partes.netloc else '(nenhum)')
for chave in ('pending_update_count', 'last_error_date', 'last_error_message', 'allowed_updates', 'ip_address'):
    if chave in i:
        print(chave + ':', i[chave])
