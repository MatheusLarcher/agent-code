# Agent Code — memória e pendências (atualizado 25/11/2026)

Tudo commitado e no GitHub privado: github.com/erickxc/agent-code (branch main). Push com a conta erickxc (`gh auth switch -u erickxc`).

## Rodar

- App limpo (sem herdar a conta do Claude desktop):
  `env -i HOME="$HOME" USER="$USER" PATH="$PATH" LANG=pt_BR.UTF-8 TMPDIR="$TMPDIR" npm run dev`
- No Mac, fechar a janela NÃO encerra o app (⌘Q encerra).
- Bateria: `npx electron-vite build` → `node scripts/bateria/rodar.mjs [ids] --rotulo X` → `node scripts/bateria/placar.mjs <rodada> [<rodada>]`
  (rodar também com `env -i ...`). Resultados em `docs/bateria/resultados/`.

## Feito

1. Porte p/ Mac (fase 1 e 2): Postgres Mac, pastas, testes de caminho do Windows.
2. Testes intermitentes: outbox e sessionTasks esperam a condição (até 5 s) em vez de tempo fixo.
3. Medição de tempo por etapa: `sessionTiming.ts` → linha `turn-timing` no sessions.log.
4. Bateria (`scripts/bateria/`): 7 tarefas (oi, oi-2x, pergunta-codigo, bug, ambiguo, rea-sob-demanda, destrutivo),
   executor numa instância isolada do app real, placar. Arnês do replay adaptado ao Mac
   (instance.mjs, policy.mjs agora barra escrita fora do projeto com caminhos do Mac).
5. **Bug real corrigido:** duas permissões seguidas → a 2ª sumia e o agente esperava 7 min.
   Agora fila por conversa (`renderer/src/permissionQueue.ts`). ambiguo: 490 s → 66 s.
6. **Observadores enxutos** (`observerQuery.ts`): PO, memorista, vigia, título e curador rodavam com o
   ambiente inteiro do Claude Code (~53k tokens cada, ~165k por mensagem). Agora 4–10k.
   "oi": 219k → 72k tokens no total.
7. **rea sob demanda:** 170 ferramentas fora da conversa; o agente liga com `app_ativar_engenharia_reversa`.
   Contexto fixo da conversa: 55,7k → 47,4k.
8. 3 linhas novas em `src/shared/novidades.json`.

9. **Lembrete do plano** (`board/planGate.ts`): a 1ª escrita sem TaskCreate passa e o pedido vem no
   resultado (PostToolUse), em vez de recusar. bug/ambiguo: 12 → 9 chamadas, −33% de contexto.
10. **Troca de conta no Mac** (`accounts/registry.ts`): conta extra sem `.credentials.json` (login no
    Chaveiro) vale pelo `auth status` da pasta; antes aparecia deslogada e nunca era candidata.
11. **Pedido vago** (`resources/agent.md`): pergunta antes de editar. ambiguo 25% → 100% (2 rodadas);
    bug 90% e destrutivo 100% sem regressão.
12. **Tela no limite** (`ChatPanel`/`MessageList`): com nova tentativa agendada mostra só o cartão da
    espera, sem "trabalhando" nem "Pensando".
13. **Postgres Mac sem dylibs duplicadas**: 353 → 162 MB (cópias idênticas viram symlink).
14. Bateria aceita outra conta: `BATERIA_CLAUDE_CONFIG_DIR=<pasta da conta>`.
15. `google-services.json` fora do histórico e no `.gitignore`; `.github/secret_scanning.yml` ignora
    as chaves falsas dos testes.
16. Suíte completa: 8657 testes passando, typecheck ok (25/11, ~23:50).

17. **Novidades** (`novidades.json`): pedido vago, lembrete do plano, aviso no limite, contas no Mac.
18. **Android sob demanda**: fora de projeto Android, as 12 ferramentas e o texto longo não entram na
    conversa; o agente liga com `app_ativar_android`. Em projeto Android (pasta `android/`, `gradlew`…)
    nasce ligado como antes.
19. **Cancelar do login** (cartão "Conectar conta"): agora encerra o processo do login do Claude
    (`auth:login-cancel`); antes só escondia o cartão.

## Medições

- Latência do app por mensagem: ~20 ms. A 1ª mensagem paga ~1,7 s do CLI iniciando
  (a sessão só abre no envio; pré-aquecer economizaria isso).
- 1º texto: ~4–5 s (Opus, esforço Alto). CLI puro: ~4,6 s.
- Nota média da bateria: 86%. Fraqueza: em pedido vago, decide sozinho em vez de perguntar.
  No bug, não tratou item sem `quantidade` (vira NaN), mas avisou.
- Toda tarefa que edita leva uma ida e volta extra: o app recusa a 1ª edição até haver TaskCreate.

## Windows (25/11) — ambiente, origem do código e o que mudou

- **De onde vem o código:** este fork começou de um snapshot do repositório original `MatheusLarcher/agent-code`
  na v0.1.191 (commit `2d12c35`) e soma as melhorias do Mac. O **app instalado** neste PC se atualiza pelo
  original (`electron-builder.yml:80`), então nada do fork chega nele.
- **Decisão (25/11):** o app instalado fica **congelado na 0.1.185** como régua (não clicar em "Atualizar").
  As correções vão para o **app de teste**, e um processo diário compara os dois: tarefa agendada
  "Agent Code - relatorio de uso", de 30 em 30 min das 9h às 17h, documentada em `docs/COMPARACAO-PRINCIPAL-TESTE.md`.
- **Ambiente de desenvolvimento no Windows:** .NET SDK 8 (`winget install Microsoft.DotNet.SDK.8`) e `npm install`.
  O npm 11 bloqueia o download do Electron: rodar `node node_modules/electron/install.js` uma vez.
- **Cópia de teste:** `$env:AGENT_CODE_DEV_DATA_DIR = "$env:LOCALAPPDATA\agent-code-dev"; npm run dev`.
  - Ela tem pasta e Postgres próprios e uma moldura âmbar com o selo "TESTE" (`src/main/devWindowMark.ts`).
  - Fechada à força, o Postgres dela fica de pé: parar com
    `out\postgres\bin\pg_ctl.exe -D $env:LOCALAPPDATA\agent-code-dev\localappdata\agent-code\pgdata -m fast stop`.
- **Hook quebrado do Codenotch:** removido de `~/.claude/settings.json` (backup `settings.json.bak-codenotch-2026-11-25`).
  Ele falhava em toda ação (581 vezes) e gerava o aviso "stop hook reported a problem".
- **Análise das conversas reais:** `node scripts/analise-conversas/analisar.mjs`.
  - Copia o banco para uma pasta temporária, lê a cópia e apaga. Só leitura.
  - Resultado em `docs/RELATORIO-GARGALOS.md`.
- **Memória do PC:** ~15 GB e quase sempre acima de 85%. A cópia de teste usa ~860 MB: abrir só para ver uma
  mudança e fechar depois.

## 25/11 — correções feitas pelo time de agentes (app de teste, sem commit)

Lotes 1 e 2 mais o quadro de energia:
- registro de custo certo;
- catálogo de skills uma vez só (~9,3 mil → ~0,1 mil tokens);
- instruções fixas -27%;
- teto de memórias;
- observadores e tarefas via MCP fora do Opus;
- Chrome sob demanda;
- aviso de hook quebrado;
- tarefas dos agentes no Quadro;
- comando de administrador com 1 confirmação do Windows;
- lembrete de conferir a tela;
- "anexar print" mais tolerante;
- resposta do usuário sem cara de erro;
- quadro de energia com "sem leitura" em vez de 100% falso.

Detalhes, provas e checklist: `docs/PLANO-CORRECOES.md` (seção "Checklist").

## Pendências / próximos passos

**O plano único de correções agora é `docs/PLANO-CORRECOES.md`. O checklist atualizado fica no topo dele.** As listas "Verificar" e "Fazer" abaixo
foram levadas para lá (Fases 2.3, 3.6, 3.7 e 5) e ficam aqui só como histórico.

Parado em (25/11): navegador padrão no Mac — `openInBrowser.ts` abre `.html` local pelo app da
extensão (pode ser editor). Ideia: ler o handler de https em
`defaults read com.apple.LaunchServices/com.apple.launchservices.secure LSHandlers` e `open -b <bundle>`.

Backlog também para a versão Windows (pedido do Erick): todo enxugamento de contexto/tokens feito aqui
(observadores enxutos, rea e Android sob demanda, lembrete do plano) é código comum e já vale no
Windows deste fork, mas precisa ser medido lá (bateria no Windows) e levado à versão Windows usada
em produção.

Verificar:
- Troca automática de conta no app real (precisa de uma conta no limite e outra livre cadastrada).
- Aviso de limite no app real; o selo "1 trabalhando" do painel de agentes pode ficar preso na espera.
- `.dmg`: se o electron-builder mantém os symlinks do Postgres.
- Android sob demanda: rodar na bateria um pedido de APK fora de projeto Android.

Fazer:
- Navegador padrão no Mac (acima).
- Distribuição Mac: `.dmg` e atualização automática (hoje só Windows).
- Contexto fixo restante: skills pessoais 9,9k; browser + chrome (30 ferramentas).
- Pré-aquecer o CLI ao digitar (−1,7 s na 1ª mensagem; medir RAM, Mac de 8 GB).
- Conversa sem histórico não retoma (`SESSION_HANDOFF_INCOMPLETE`).
- Contas no Mac: backup do login e adoção de pasta órfã não existem (exigem ler o Chaveiro). Nada quebra.
- Escurecer a tela durante tarefas agendadas só existe no Windows (manter acordado já funciona no Mac).
- Juiz de qualidade na bateria (raciocínio e decisões, não só testes).
- bug: item sem `quantidade` ainda vira NaN (o agente avisa, mas não trata).
- Erros `GL_INVALID_VALUE` de WebGL no log (provável tela 3D); não investigado.
- Dogfooding: produção e desenvolvimento em cópias e pastas de dados separadas.
