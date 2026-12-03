#!/usr/bin/env bash
# Build do Linux (.deb), espelho do scripts/build-installer.bat. Roda DENTRO da distro
# de build do WSL2, numa cópia da árvore de trabalho no disco do Linux (nunca em /mnt/c:
# o npm ali destruiria o node_modules do Windows). Quem copia e chama é o
# scripts/wsl-build-linux.sh, que o build-installer.bat roda depois do Windows.
#
# NÃO sobe a versão (o Windows já subiu e esta cópia traz o package.json dele) e NÃO
# publica. Falha com mensagem clara se qualquer conferência não passar.
#
#   bash scripts/build-installer.sh
#   AGENT_CODE_SKILLS_DIR=/mnt/d/.../skills bash scripts/build-installer.sh
set -euo pipefail
cd "$(dirname "$0")/.."

erro() {
  echo
  echo "[ERRO] $*"
  echo
  exit 1
}

echo "============================================"
echo "  Agent Code - Larcher Tech"
echo "  gerando o pacote do Linux (.deb)..."
echo "============================================"

[ -f package.json ] || erro "package.json não encontrado: rode dentro do repositório."
command -v node >/dev/null || erro "node não está instalado na distro de build."
command -v npm >/dev/null || erro "npm não está instalado na distro de build."
[ "$(uname -m)" = x86_64 ] || erro "o pacote do Linux é só x64; esta máquina é $(uname -m)."
case "$(pwd)" in /mnt/*) erro "rode numa cópia no disco do Linux, não em $(pwd) (o npm quebraria o node_modules do Windows).";; esac

VERSAO="$(node -p "require('./package.json').version")"
echo "Versão desta build: $VERSAO (lida do package.json; o Linux nunca sobe a versão)"

# --- Motor e libs: o que o package.json pede tem que estar em node_modules ---
node scripts/sync-engine.mjs --check || erro "o motor (Claude Code CLI) não está instalado para Linux."
node scripts/check-deps.mjs || erro "dependências ausentes: rode 'npm ci --onnxruntime-node-install-cuda=skip' nesta cópia."

echo "Executando npm run package:linux..."
npm run package:linux || erro "a geração do .deb falhou; veja a mensagem acima."

DEB="dist/AgentCode-linux-amd64.deb"
APP="dist/linux-unpacked/resources/app"
RES="dist/linux-unpacked/resources"
[ -f "$DEB" ] || erro "o empacotamento terminou, mas $DEB não existe."

# --- Conferências (as mesmas do .bat, no lugar do Windows) ---
node scripts/sync-engine.mjs --verify "$APP" || erro "o pacote saiu sem o motor, ou com versão diferente."
node scripts/stage-skills.mjs --verify "$APP" || erro "o pacote saiu sem as skills."
node scripts/stage-postgres.mjs --verify "$RES/postgres" || erro "o pacote saiu sem o PostgreSQL, ou com biblioteca fora do pacote."
node scripts/check-deps.mjs --verify "$APP" || erro "o pacote saiu sem alguma lib do package.json."

[ -x "$RES/linux-admin/admin-helper" ] || erro "o pacote saiu sem o ajudante de administrador (resources/linux-admin)."
[ -f "$RES/linux-admin/com.larchertech.agentcode.admin.policy" ] || erro "o pacote saiu sem a ação do polkit."
[ -d "$APP/node_modules/onnxruntime-node/bin/napi-v3/linux" ] || erro "o pacote saiu sem os binários Linux do onnxruntime."
for fora in "$RES/windows-control" "$RES/7zip" "$APP/node_modules/onnxruntime-node/bin/napi-v3/win32" "$APP/node_modules/onnxruntime-node/bin/napi-v3/darwin"; do
  [ ! -e "$fora" ] || erro "o pacote do Linux levou $fora, que é só de outro sistema."
done
for fonte in src docs smartfone-remote broker; do
  [ ! -e "$APP/$fonte" ] || erro "o pacote levou a pasta $fonte do projeto (a lista de arquivos do electron-builder.yml não foi aplicada)."
done
if find dist/linux-unpacked \( -name '*.onnx' -o -name 'ms-playwright' -o -name '*Suporte*.exe' \) | grep -q .; then
  erro "o pacote levou modelo de voz, Chromium do Playwright ou o exe do suporte (vão no primeiro uso ou só na Release)."
fi

grep -q "^version: $VERSAO\$" dist/latest-linux.yml 2>/dev/null || erro "dist/latest-linux.yml não existe ou não é da versão $VERSAO."
grep -q "AgentCode-linux-amd64.deb" dist/latest-linux.yml || erro "dist/latest-linux.yml não aponta para AgentCode-linux-amd64.deb."

GRAVAVEL="$(find dist/linux-unpacked -perm -0002 ! -type l | head -3)"
[ -z "$GRAVAVEL" ] || erro "o pacote tem arquivos que qualquer usuário pode alterar (ex.: $GRAVAVEL)."

if command -v dpkg-deb >/dev/null; then
  # Saída em variável: `dpkg-deb -c | grep -q` falha com pipefail (o grep sai cedo e o
  # dpkg-deb leva SIGPIPE), mesmo com o arquivo lá dentro.
  [ "$(dpkg-deb -f "$DEB" Version)" = "$VERSAO" ] || erro "o campo Version do .deb não é $VERSAO."
  CONTEUDO="$(dpkg-deb -c "$DEB")"
  grep -q "resources/linux-admin/admin-helper" <<<"$CONTEUDO" || erro "o ajudante de administrador não está dentro do .deb."
  echo "Depends: $(dpkg-deb -f "$DEB" Depends)"
fi

echo "============================================"
echo "  .DEB GERADO COM SUCESSO"
echo "============================================"
echo "Arquivo: $(pwd)/$DEB"
echo "Tamanho: $(stat -c %s "$DEB") bytes"
echo "Instalar: sudo apt install ./AgentCode-linux-amd64.deb"
