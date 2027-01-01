#!/bin/bash
# setes-marketing na SaveInCloud: deixa o Chromium que desenha as artes instalado e testado.
# O deploy-pos.sh chama este arquivo depois da compilação. Não lê o .env, o banco nem o Telegram.
# O navegador mora fora do ROOT, para o deploy não baixar de novo. A versão é a do playwright-core do projeto.
set -euo pipefail
cd "$(dirname "$0")/../.."
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-/home/jelastic/chromium}"

echo "[arte] Chromium em $PLAYWRIGHT_BROWSERS_PATH"
timeout 180 node apps/captura/node_modules/playwright-core/cli.js install chromium-headless-shell 2>&1 | sed '/■/d'
timeout 60 node deploy/saveincloud/verificar-arte.mjs
