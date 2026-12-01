#!/usr/bin/env bash
# Chamado pelo scripts\build-installer.bat depois do build do Windows, dentro da distro de
# build do WSL2 (AgentCodeBuild):
#
#   wsl -d AgentCodeBuild -- bash /mnt/c/.../scripts/wsl-build-linux.sh <repo em /mnt> D:/caminho/das/skills
#
# 1. Espelha a ÁRVORE DE TRABALHO do Windows (não um git clone: o bump de versão e o
#    carimbo das novidades que o .bat acabou de fazer ainda não estão commitados) para
#    o disco do Linux, sem node_modules/out/dist.
# 2. `npm ci` só quando o package-lock mudou (sem os binários CUDA do onnxruntime e sem
#    baixar o Chromium do Playwright, que vai no primeiro uso).
# 3. Roda scripts/build-installer.sh na cópia e traz o .deb e o latest-linux.yml de volta
#    para o dist\ do Windows.
set -euo pipefail

SRC="${1:?uso: wsl-build-linux.sh <repo em /mnt> <pasta de skills do Windows>}"
SKILLS_WIN="${2:?falta a pasta de skills do Windows}"
DEST="$HOME/agent-code-build"

erro() {
  echo
  echo "[ERRO Linux] $*"
  exit 1
}

[ -f "$SRC/package.json" ] || erro "$SRC não é o repositório do Agent Code."
command -v rsync >/dev/null || erro "rsync não está instalado na distro de build (sudo apt install rsync)."
command -v node >/dev/null || erro "node não está instalado na distro de build."

echo "[Linux] copiando a árvore de trabalho para $DEST..."
mkdir -p "$DEST"
# --safe-links + /.claude fora: as junções locais do Windows (ex.: .claude/skills/*)
# viram links quebrados no Linux e o electron-builder para no primeiro deles.
# (Sem --delete-excluded: apagaria o node_modules e o out/ em cache da cópia.)
rm -rf "$DEST/.claude" "$DEST/.superpowers"
# --chmod: o NTFS aparece no WSL como 777; sem normalizar, o .deb instalaria em /opt
# arquivos que qualquer usuário pode alterar (inclusive o ajudante de administrador).
rsync -a --delete --safe-links --chmod=D755,F644 \
  --exclude node_modules --exclude /out --exclude /dist --exclude /.git \
  --exclude /.seed-skills --exclude /smartfone-remote/android --exclude '*.log' \
  --exclude /.claude --exclude /.superpowers \
  "$SRC/" "$DEST/"

cd "$DEST"
chmod 755 resources/linux/admin/admin-helper
LOCK_HASH="$(sha256sum package-lock.json | cut -d' ' -f1)"
if [ "$(cat node_modules/.agent-code-lock 2>/dev/null || true)" != "$LOCK_HASH" ]; then
  echo "[Linux] package-lock mudou: npm ci..."
  PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci --no-audit --no-fund --onnxruntime-node-install-cuda=skip \
    || erro "npm ci falhou na distro de build."
  echo "$LOCK_HASH" > node_modules/.agent-code-lock
fi

# O wsl.exe come as barras invertidas: o .bat manda o caminho com "/" (D:/...).
SKILLS_DIR="$(wslpath -a "${SKILLS_WIN//\\//}")"
[ -d "$SKILLS_DIR" ] || erro "a pasta de skills $SKILLS_WIN ($SKILLS_DIR) não está visível no WSL."
AGENT_CODE_SKILLS_DIR="$SKILLS_DIR" bash scripts/build-installer.sh

mkdir -p "$SRC/dist"
cp -f dist/AgentCode-linux-amd64.deb dist/latest-linux.yml "$SRC/dist/"
echo "[Linux] .deb e latest-linux.yml copiados para o dist do Windows."
