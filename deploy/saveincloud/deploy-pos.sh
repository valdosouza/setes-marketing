#!/bin/bash
# setes-marketing na SaveInCloud: o que roda depois de cada deploy por Git.
# Mora no nó Node.js em /home/jelastic/deploy-pos.sh. Não contém segredo.
# No portal, o hook Post do ROOT é uma linha só:  bash /home/jelastic/deploy-pos.sh
# Ver deploy-github-saveincloud.md, §5.
set -euo pipefail

if [ "$(id -u)" -eq 0 ]; then
  exec runuser -l nodejs -c "bash /home/jelastic/deploy-pos.sh"
fi
if [ "$(id -un)" != "nodejs" ]; then
  echo "[deploy-pos] rodando como $(id -un); precisa ser nodejs" >&2
  exit 1
fi

export PATH=/home/jelastic/.local/bin:$PATH CI=true COREPACK_ENABLE_DOWNLOAD_PROMPT=0
cd /home/jelastic/ROOT
echo "[deploy-pos] $(date -u +%FT%TZ) commit $(git log -1 --format=%h 2>/dev/null || echo '?')"

ln -sfn /home/jelastic/.env.saveincloud .env
ln -sfn /home/jelastic/ecosystem.config.cjs ecosystem.config.cjs
[ -x /home/jelastic/.local/bin/pnpm ] || corepack enable --install-directory /home/jelastic/.local/bin pnpm

pnpm install --frozen-lockfile
pnpm build
bash deploy/saveincloud/preparar-arte.sh || echo "[deploy-pos] AVISO: a arte nao esta pronta"
pnpm migrate up
# Primeira autorizacao do Instagram: o token vem do .env e e guardado cifrado no banco. Depois disso o worker so o confere.
if grep -q '^INSTAGRAM_ACCESS_TOKEN=.' .env; then
  pnpm admin tenant:instagram --slug setes --se-ausente || echo "[deploy-pos] AVISO: o Instagram nao foi ligado"
fi
pm2 startOrReload ecosystem.config.cjs --update-env
# Textos aprovados da serie. So depois do reload: o worker antigo trataria as partes como ideias comuns.
pnpm admin tenant:serie --slug setes --arquivo db/series/por-dentro-do-vault.json || echo '[deploy-pos] AVISO: a serie nao foi carregada'

echo "[deploy-pos] $(date -u +%FT%TZ) ok"
