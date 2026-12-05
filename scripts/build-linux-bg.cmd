@echo off
REM Gera o .deb no WSL em segundo plano (chamado pelo build-installer.bat).
REM Uso: build-linux-bg.cmd <distro> <repo no WSL> <skills com "/">
REM Escreve dist\linux-build.log e, no fim, dist\linux-build.rc com "ok" ou "falhou".
wsl.exe -d %1 -- bash "%~2/scripts/wsl-build-linux.sh" "%~2" "%~3" > "dist\linux-build.log" 2>&1
if errorlevel 1 (
    (echo falhou)> "dist\linux-build.rc"
) else (
    (echo ok)> "dist\linux-build.rc"
)
