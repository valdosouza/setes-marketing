#!/bin/bash
# Teste: o Chromium sem tela do Playwright roda no nó Node.js da SaveInCloud?
# Tudo fica em ~/teste-chromium. Não toca o ROOT, o .env, o PM2 nem o banco. Não lê nem mostra segredo.
# Baixa: o pacote playwright-core (npm), o Chromium sem tela (CDN do Playwright) e, só se faltarem
# bibliotecas de sistema, seis pacotes do repositório oficial do AlmaLinux, abertos numa pasta de usuário.
# Para apagar depois: rm -rf ~/teste-chromium
set -u -o pipefail
D="$HOME/teste-chromium"
mkdir -p "$D" && cd "$D" || { echo "FALHOU: nao criou $D"; exit 1; }
export PLAYWRIGHT_BROWSERS_PATH="$D/browsers"
tem() { command -v "$1" >/dev/null 2>&1 && echo sim || echo nao; }

echo "== 1. sistema"
cat /etc/redhat-release 2>/dev/null
echo "node $(node -v) | usuario $(id -un) | sudo sem senha: $(sudo -n true 2>/dev/null && echo sim || echo nao)"
echo "ferramentas: curl=$(tem curl) rpm2cpio=$(tem rpm2cpio) cpio=$(tem cpio) python3=$(tem python3) dnf=$(tem dnf)"
echo "== 2. memoria antes (MB)"
free -m | sed -n 1,2p
echo "== 3. disco livre"
df -h "$HOME" | tail -1

echo "== 4. instalando playwright-core 1.66.0"
[ -f package.json ] || npm init -y >/dev/null 2>&1
npm i --no-audit --no-fund playwright-core@1.66.0 >npm.log 2>&1 || { echo "FALHOU: npm i (ver $D/npm.log)"; tail -5 npm.log; exit 1; }

echo "== 5. baixando o Chromium sem tela"
npx playwright-core install chromium-headless-shell >install.log 2>&1
grep -i -E "not officially supported|fallback|error|failed" install.log | head -5
BIN=$(find "$D/browsers" -type f \( -name headless_shell -o -name chrome-headless-shell \) 2>/dev/null | head -1)
[ -n "$BIN" ] || { echo "FALHOU: binario nao encontrado (ver $D/install.log)"; tail -5 install.log; exit 1; }
echo "binario: ${BIN#"$D"/}"
echo "tamanho em disco: $(du -sh "$D/browsers" | cut -f1)"

faltam() { ldd "$BIN" 2>/dev/null | grep "not found" | awk '{print $1}' | sort -u | tr '\n' ' '; }
echo "== 6. bibliotecas do sistema que faltam"
FALTAM=$(faltam)
[ -n "$FALTAM" ] && echo "FALTAM: $FALTAM" || echo "nenhuma"

if [ -n "$FALTAM" ]; then
  echo "== 6b. plano B: bibliotecas do AlmaLinux numa pasta de usuario (sem root)"
  ARQ=$(uname -m)
  VER=$( . /etc/os-release 2>/dev/null; echo "${VERSION_ID%%.*}" )
  case "$VER" in 8|9|10) ;; *) VER=9 ;; esac
  BASE="https://repo.almalinux.org/almalinux/$VER"
  mkdir -p rpms libs
  cat > cpio.py <<'EOF'
import os, sys
d = sys.stdin.buffer.read()
i = 0
while i + 110 <= len(d) and d[i:i + 6] in (b'070701', b'070702'):
    f = [int(d[i + 6 + 8 * k:i + 14 + 8 * k], 16) for k in range(13)]
    modo, tamanho, n = f[1], f[6], f[11]
    nome = d[i + 110:i + 110 + n - 1].decode()
    i = (i + 110 + n + 3) & ~3
    dados = d[i:i + tamanho]
    i = (i + tamanho + 3) & ~3
    if nome == 'TRAILER!!!':
        break
    partes = [p for p in nome.split('/') if p not in ('', '.')]
    if not partes or '..' in partes:
        continue
    nome = '/'.join(partes)
    tipo = modo & 0o170000
    if tipo == 0o040000:
        os.makedirs(nome, exist_ok=True)
        continue
    os.makedirs(os.path.dirname(nome) or '.', exist_ok=True)
    if os.path.lexists(nome):
        os.remove(nome)
    if tipo == 0o120000:
        os.symlink(dados.decode(), nome)
    elif tipo == 0o100000:
        with open(nome, 'wb') as saida:
            saida.write(dados)
        os.chmod(nome, 0o755)
EOF
  abrir() { if [ "$(tem cpio)" = sim ]; then cpio -idm --quiet 2>/dev/null; else python3 "$D/cpio.py"; fi; }
  baixar() {
    local lista nome
    lista=$(curl -fsSL -m 60 "$BASE/$1/$ARQ/os/Packages/") || return 1
    nome=$(printf '%s' "$lista" | grep -o "href=\"$2-[0-9][^\"]*\\.$ARQ\\.rpm\"" | sed 's/^href="//; s/"$//' | sort -V | tail -1)
    [ -n "$nome" ] || return 1
    curl -fsSL -m 180 -o "rpms/$nome" "$BASE/$1/$ARQ/os/Packages/$nome" || return 1
    ( cd libs && rpm2cpio "../rpms/$nome" | abrir ) || return 1
    echo "  aberto: $nome"
  }
  for p in nspr nss-util nss nss-softokn nss-softokn-freebl alsa-lib; do
    baixar AppStream "$p" || baixar BaseOS "$p" || echo "  NAO CONSEGUI: $p"
  done
  export LD_LIBRARY_PATH="$D/libs/usr/lib64${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  FALTAM=$(faltam)
  [ -n "$FALTAM" ] && echo "AINDA FALTAM: $FALTAM" || echo "com a pasta de usuario: nenhuma falta"
  echo "tamanho da pasta de bibliotecas: $(du -sh libs 2>/dev/null | cut -f1)"
fi

cat > probe.cjs <<'EOF'
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const html = '<!doctype html><meta charset="utf-8"><body style="margin:0"><article style="width:1080px;height:1350px;' +
  'background:#1b3a5f;color:#fff;font:800 112px sans-serif;display:flex;align-items:flex-end;padding:80px;box-sizing:border-box">' +
  'Teste de render <span style="color:#7cc0f5">no servidor</span></article>';
const numero = (texto, campo) => Number(new RegExp('^' + campo + ':\\s+(\\d+)', 'm').exec(texto)?.[1] ?? 0) / 1024;
function disponivel() {
  try { return numero(fs.readFileSync('/proc/meminfo', 'utf8'), 'MemAvailable'); } catch { return 0; }
}
function chromiumMb() {
  let rss = 0, pss = 0;
  for (const pid of fs.readdirSync('/proc').filter((nome) => /^\d+$/.test(nome))) {
    try {
      if (!/headless_shell|chrome-headless-shell/.test(fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8'))) continue;
      rss += numero(fs.readFileSync('/proc/' + pid + '/status', 'utf8'), 'VmRSS');
      try { pss += numero(fs.readFileSync('/proc/' + pid + '/smaps_rollup', 'utf8'), 'Pss'); } catch { /* sem smaps_rollup */ }
    } catch { /* processo terminou */ }
  }
  return { rss, pss };
}
async function tentar(nome, args) {
  let browser;
  const antes = disponivel();
  let menor = antes;
  const pico = { rss: 0, pss: 0 };
  const medir = () => {
    const agora = chromiumMb();
    pico.rss = Math.max(pico.rss, agora.rss);
    pico.pss = Math.max(pico.pss, agora.pss);
    menor = Math.min(menor, disponivel());
  };
  const relogio = setInterval(medir, 100);
  try {
    const inicio = Date.now();
    browser = await chromium.launch({ args });
    const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
    const tempos = [];
    let png;
    for (let i = 0; i < 7; i += 1) {
      const t = Date.now();
      await page.setContent(html, { waitUntil: 'load' });
      png = await page.locator('article').screenshot({ type: 'png' });
      tempos.push(Date.now() - t);
      medir();
    }
    console.log('OK (' + nome + '): 7 PNG de ' + png.readUInt32BE(16) + 'x' + png.readUInt32BE(20) + ', o ultimo com ' +
      png.length + ' bytes | abrir + 7 renders: ' + (Date.now() - inicio) + ' ms | por PNG: ' + tempos.join(', ') + ' ms');
    console.log('memoria do Chromium no pico: ' + Math.round(pico.pss) + ' MB proporcional (PSS; 0 = o no nao informa), ' +
      Math.round(pico.rss) + ' MB somando os processos (RSS, conta duas vezes o que e compartilhado)');
    console.log('memoria disponivel no no: ' + Math.round(antes) + ' MB antes, ' + Math.round(menor) + ' MB no pior momento');
    return true;
  } catch (erro) {
    const linhas = String(erro && erro.message).replace(/\x1b\[[0-9;]*m/g, '').split('\n').map((l) => l.replace(/^\s*-\s*/, '').trim());
    const causa = linhas.filter((l) => /error while loading|No usable sandbox|sandbox|Failed to|cannot open|FATAL/i.test(l) && !/<launching>/.test(l));
    console.log('FALHOU (' + nome + '): ' + linhas[0] + '\n  ' + [...new Set(causa)].slice(0, 6).join('\n  ').slice(0, 1200));
    return false;
  } finally {
    clearInterval(relogio);
    if (browser) await browser.close().catch(() => undefined);
  }
}
(async () => {
  const comuns = ['--disable-dev-shm-usage', '--disable-gpu'];
  const semSandbox = process.argv.includes('--sem-sandbox');
  if (!semSandbox && await tentar('como o Playwright abre por padrao', comuns)) return;
  await tentar('com --no-sandbox explicito', [...comuns, '--no-sandbox']);
})();
EOF

echo "== 7. render de 7 imagens 1080x1350"
node probe.cjs
echo "== 8. memoria depois (MB)"
free -m | sed -n 1,2p
echo "== fim. Copie tudo desde '== 1. sistema' e mande para a sessao."
