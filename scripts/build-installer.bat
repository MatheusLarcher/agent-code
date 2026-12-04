@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion

cd /d "%~dp0.."

echo ============================================
echo   Agent Code - Larcher Tech
echo   gerando instalador...
echo ============================================
echo.

if not exist "package.json" (
    echo [ERRO] package.json nao encontrado.
    echo Execute este script dentro do repositorio do Agent Code.
    echo.
    pause
    exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
    echo [ERRO] npm nao foi encontrado no PATH.
    echo Instale o Node.js ou abra um terminal com o ambiente correto.
    echo.
    pause
    exit /b 1
)

REM --- Motor: atualiza o Claude Code CLI (Agent SDK) para a ultima versao ---
REM O motor tem que viajar DENTRO do setup; senao um update feito em outra
REM maquina nao chega aqui (e vice-versa).
echo Verificando o motor (Claude Code CLI)...
call node "%~dp0sync-engine.mjs"
if errorlevel 1 (
    echo.
    echo [ERRO] Nao foi possivel garantir o motor atualizado.
    echo.
    pause
    exit /b 1
)
echo.

REM --- Motor OFICIAL desde a 2.1.321 (decisao de 09/11/2026): o CLI virou bytecode ---
REM --- e o exe recompilado (engine-override.mjs) parou na 2.1.304. Nao trocar mais. ---

REM --- Libs do package.json instaladas? O electron-builder so empacota o que ---
REM --- ja esta em node_modules; lib nova sem npm install sai fora do setup.  ---
call node "%~dp0check-deps.mjs"
if errorlevel 1 (
    echo Instalando as dependencias que faltam...
    call npm install
    call node "%~dp0check-deps.mjs"
    if errorlevel 1 (
        echo.
        echo [ERRO] Dependencias ausentes mesmo apos npm install.
        echo.
        pause
        exit /b 1
    )
)
echo.

REM --- Controle de versao automatico: incrementa o patch a cada execucao ---
set "VERSAO="
for /f "delims=" %%V in ('node "%~dp0bump-version.mjs"') do set "VERSAO=%%V"
if not defined VERSAO (
    echo [ERRO] Nao foi possivel incrementar a versao em package.json.
    echo.
    pause
    exit /b 1
)
echo Versao desta build: !VERSAO!
echo.

REM --- Linux: o .deb da MESMA versao, gerado na distro de build do WSL2 ---
REM --- Decisao do usuario: sem o Linux, nada e publicado (nem o Windows). ---
set "DISTRO=AgentCodeBuild"
wsl.exe -d !DISTRO! -- true >nul 2>nul
if errorlevel 1 (
    echo.
    echo [ERRO] A distro de build do Linux "!DISTRO!" nao existe no WSL.
    echo        Sem o pacote do Linux a release nao pode ser publicada.
    echo        Crie a distro ^(Ubuntu 26.04^) e instale node, npm, rsync e as ferramentas de build.
    echo.
    pause
    exit /b 1
)
set "SKILLS_WIN="
for /f "delims=" %%S in ('node "%~dp0stage-skills.mjs" --print-cache-dir') do set "SKILLS_WIN=%%S"
if not defined SKILLS_WIN (
    echo.
    echo [ERRO] Pasta de skills do cache nao encontrada ^(~\.agent-code\location.json^).
    echo.
    pause
    exit /b 1
)
REM O wsl.exe come as barras invertidas dos argumentos: os caminhos vao com "/".
set "SKILLS_WIN=!SKILLS_WIN:\=/!"
set "CD_FWD=%CD:\=/%"
set "REPO_WSL="
for /f "delims=" %%W in ('wsl.exe -d !DISTRO! -- wslpath -a "!CD_FWD!"') do set "REPO_WSL=%%W"
if not defined REPO_WSL (
    echo.
    echo [ERRO] Nao foi possivel converter "%CD%" para um caminho do WSL.
    echo.
    pause
    exit /b 1
)
echo.
echo Gerando o pacote do Linux na distro !DISTRO!...
del /q "dist\AgentCode-linux-amd64.deb" "dist\latest-linux.yml" 2>nul
REM Roda em PARALELO com o empacotamento do Windows: a copia para o WSL ignora
REM out\, dist\ e .seed-skills, onde o Windows escreve. So o .deb volta para dist\.
del /q "dist\linux-build.log" "dist\linux-build.rc" 2>nul
if not exist dist mkdir dist
start "" /b cmd /c call "%~dp0build-linux-bg.cmd" !DISTRO! "!REPO_WSL!" "!SKILLS_WIN!"

echo Executando npm run package:win...
echo.
call npm run package:win
if errorlevel 1 (
    echo.
    echo [ERRO] A geracao do exe falhou.
    echo Verifique a mensagem acima.
    echo.
    pause
    exit /b 1
)

echo.
set "ARTIFACT="
if exist "dist\AgentCode-setup.exe" set "ARTIFACT=dist\AgentCode-setup.exe"

if not defined ARTIFACT (
    echo [ERRO] O empacotamento terminou, mas nenhum exe foi encontrado em dist\.
    echo.
    pause
    exit /b 1
)

REM --- Confere que o motor foi mesmo embutido, na versao desta build ---
call node "%~dp0sync-engine.mjs" --verify "dist\win-unpacked\resources\app"
if errorlevel 1 (
    echo.
    echo [ERRO] O instalador saiu sem o motor, ou com versao diferente.
    echo.
    pause
    exit /b 1
)

REM --- Confere que as skills do cache foram embutidas ---
call node "%~dp0stage-skills.mjs" --verify "dist\win-unpacked\resources\app"
if errorlevel 1 (
    echo.
    echo [ERRO] O instalador saiu sem as skills.
    echo.
    pause
    exit /b 1
)

REM --- Confere o PostgreSQL embutido: versao do stage e nenhuma DLL fora do Windows ---
call node "%~dp0stage-postgres.mjs" --verify "dist\win-unpacked\resources\postgres"
if errorlevel 1 (
    echo.
    echo [ERRO] O instalador saiu sem o PostgreSQL embutido, ou com dependencia fora do Windows.
    echo.
    pause
    exit /b 1
)

REM --- Confere o 7-Zip da atualizacao rapida (sem ele, todo update cai no instalador lento) ---
if not exist "dist\win-unpacked\resources\7zip\7za.exe" (
    echo.
    echo [ERRO] O instalador saiu sem resources\7zip\7za.exe.
    echo.
    pause
    exit /b 1
)

REM --- Confere que toda lib do package.json foi embutida ---
call node "%~dp0check-deps.mjs" --verify "dist\win-unpacked\resources\app"
if errorlevel 1 (
    echo.
    echo [ERRO] O instalador saiu sem alguma lib do package.json.
    echo.
    pause
    exit /b 1
)

REM --- Confere o feed da atualizacao: latest.yml desta versao e o .blockmap ---
REM --- (o electron-updater le os dois da Release; sem eles a atualizacao nao sai) ---
findstr /C:"version: !VERSAO!" "dist\latest.yml" >nul 2>nul
if errorlevel 1 (
    echo.
    echo [ERRO] dist\latest.yml nao existe ou nao e da versao !VERSAO!.
    echo.
    pause
    exit /b 1
)
if not exist "dist\AgentCode-setup.exe.blockmap" (
    echo.
    echo [ERRO] dist\AgentCode-setup.exe.blockmap nao foi gerado.
    echo.
    pause
    exit /b 1
)

REM --- Exe do cliente do suporte remoto: vai na mesma Release, FORA do setup ---
REM --- (o link do cliente baixa releases/latest/download/AgentCode-Suporte.exe) ---
echo.
echo Gerando o exe do suporte remoto...
call npm run suporte:build
if errorlevel 1 (
    echo.
    echo [ERRO] A geracao de dist\AgentCode-Suporte.exe falhou.
    echo.
    pause
    exit /b 1
)
if not exist "dist\AgentCode-Suporte.exe" (
    echo.
    echo [ERRO] dist\AgentCode-Suporte.exe nao foi gerado.
    echo.
    pause
    exit /b 1
)
dir /s /b "dist\win-unpacked\*Suporte*.exe" >nul 2>nul
if not errorlevel 1 (
    echo.
    echo [ERRO] O exe do suporte foi parar dentro do setup; ele so pode ir na Release.
    echo.
    pause
    exit /b 1
)

REM --- A lista de arquivos do electron-builder.yml foi aplicada? (sem ela o setup leva o projeto inteiro) ---
for %%P in (src docs smartfone-remote broker) do (
    if exist "dist\win-unpacked\resources\app\%%P" (
        echo.
        echo [ERRO] O setup levou a pasta %%P do projeto: a lista de arquivos do electron-builder.yml nao foi aplicada.
        echo.
        pause
        exit /b 1
    )
)

REM --- Espera o pacote do Linux, que comecou junto com o Windows ---
echo.
echo Esperando o pacote do Linux terminar...
:esperaLinux
if not exist "dist\linux-build.rc" (
    ping -n 6 127.0.0.1 >nul
    goto esperaLinux
)
type "dist\linux-build.log"
findstr /B /C:"ok" "dist\linux-build.rc" >nul 2>nul
if errorlevel 1 (
    echo.
    echo [ERRO] O pacote do Linux falhou ^(mensagem acima^). Nada sera publicado.
    echo        Corrija e rode este script de novo; o Windows ja esta em dist\.
    echo.
    pause
    exit /b 1
)
findstr /C:"version: !VERSAO!" "dist\latest-linux.yml" >nul 2>nul
if errorlevel 1 (
    echo.
    echo [ERRO] dist\latest-linux.yml nao existe ou nao e da versao !VERSAO!. Nada sera publicado.
    echo.
    pause
    exit /b 1
)
if not exist "dist\AgentCode-linux-amd64.deb" (
    echo.
    echo [ERRO] dist\AgentCode-linux-amd64.deb nao foi gerado. Nada sera publicado.
    echo.
    pause
    exit /b 1
)

for %%F in ("!ARTIFACT!") do (
    echo ============================================
    echo   EXE GERADO COM SUCESSO
    echo ============================================
    echo Arquivo: %%~fF
    echo Tamanho: %%~zF bytes
    echo Gerado em: %%~tF
)
echo.
echo O arquivo esta na pasta dist\, junto com o AgentCode-Suporte.exe do suporte remoto
echo e o AgentCode-linux-amd64.deb do Linux ^(mesma versao^).
echo.

REM --- Publicacao na Release do GitHub: so com S explicito (padrao N) ---
set "PUBLICAR=N"
REM --publicar responde S sem perguntar (para rodar sem ninguem no teclado).
if /I "%~1"=="--publicar" (
    set "PUBLICAR=S"
) else (
    set /p "PUBLICAR=Publicar a release v!VERSAO! no GitHub? (S/N) [N]: "
)
if /I "!PUBLICAR!"=="S" (
    echo.
    call node "%~dp0publish-release.mjs"
    if errorlevel 1 (
        echo.
        echo [ERRO] A publicacao falhou; o setup continua em dist\ e pode ser publicado com: npm run publish:release
        echo.
        pause
        exit /b 1
    )
    echo Release publicada.
) else (
    echo Nao publicado. Para publicar depois: npm run publish:release
)
echo.
start "" explorer.exe "%CD%\dist"
pause
endlocal
exit /b 0
