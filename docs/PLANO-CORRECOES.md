# Plano de correções e ajustes — antes de funcionalidades novas

Atualizado em 25/11/2026. Fonte dos problemas: `docs/RELATORIO-GARGALOS.md` (medido nas conversas reais) e as
pendências que estavam em `docs/MEMORIA-E-PENDENCIAS.md`.

**Regra deste plano:** nenhuma funcionalidade nova entra antes das Fases 0 a 2. Cada item só fecha com prova
(teste que falhava e passa, ou número antes/depois) anotada na coluna "Resultado".

## Situação em 26/11 (resumo)

- **Mac: tudo feito**, menos ver a troca automática de conta acontecer de verdade (5.4). Lotes 6 e 7
  fechados; `.dmg` funcionando; cofre com frase-senha (P14 do `REGISTRO.md`).
- **Windows: parado** até o Erick voltar a ele (bateria de base 0.3b, comparativo, ver as telas,
  levar os enxugamentos para a versão em uso).
- **Próxima grande mudança:** a orquestração de contexto e memórias, em `docs/orquestracao/REGISTRO.md`.
- O detalhe de cada item, com a prova, está no checklist e nas tabelas abaixo. Índice de todos os
  documentos: `docs/README.md`.

---

## Checklist — situação em 25/11/2026, 12h

Tudo abaixo está no **app de teste** (código do repositório, ainda **sem commit**). O app principal (0.1.185)
continua congelado de propósito.

### ✅ Feito
- [x] Análise das conversas reais (`docs/RELATORIO-GARGALOS.md`) e plano em fases (este arquivo)
- [x] Ambiente Windows: .NET SDK 8, dependências, app de teste com moldura âmbar e atalho na área de trabalho
- [x] Decisão 0.2: principal congelado × teste com as correções; comparativo automático de 30 em 30 min, das 9h às 17h
- [x] Hook do Codenotch funcionando (reinstalado pela outra conversa)
- [x] 1.1/1.1b Registro de custo certo: cada resposta com o próprio uso, contada uma vez
- [x] 2.1 Contexto fixo: catálogo de skills ~9,3 mil → ~0,1 mil tokens; instruções -27%; memórias com teto (3 seletores)
- [x] 2.2 Observadores não herdam o Opus; tarefas via MCP no Sonnet
- [x] 3.2 Aviso de hook quebrado na abertura
- [x] 3.3 "Anexar print" acha o cartão certo
- [x] 3.4 Resposta do usuário não aparece mais como erro
- [x] 3.5 Chrome só entra na conversa quando ligado
- [x] 3.14 Quadro de energia: "sem leitura" em vez de 100% falso (painel, prédio 3D, quadro da parede, barra do topo)
- [x] 4.1 Comando de administrador com 1 confirmação do Windows (`app_rodar_como_admin`)
- [x] 4.2 Lembrete de conferir a tela antes de dizer "pronto"
- [x] Trabalho dos agentes aparece no Quadro (tarefa → cartão)
- [x] Verificação: typecheck limpo, ~8.700 testes passando, "Novidades" e documentação atualizadas
- [x] Commit `6ed2514` enviado ao GitHub (lotes 1 e 2)
- [x] **Lote 3:**
  - 3.6 Conversa sem histórico não trava mais (`sessionResume.ts`: só "sem transcript" sobe sessão nova, com aviso);
  - 3.10 a busca reserva de memórias (TypeSafe sem decisão) respeita o "já enviada";
  - 3.11 o fim do turno não rebaixa o cartão de tarefa em andamento;
  - 3.12 instruções de tarefas e das ferramentas do app -22,9% (`agents/promptBudget.test.ts`).
  - Typecheck limpo.

### 🗺️ Plano das pendências (25/11, noite — feito no Mac)

**Lote 6 — feito no Mac em 25/11 (noite), sem commit até o usuário pedir:**
- [x] 3.20b Escolha de memórias (Haiku) começa no início do envio, em paralelo com catálogos e contexto. *Não medido em tempo: a cópia de teste tem 1 memória.*
- [x] 3.17 Decisão do TypeSafe passa pelo "já enviada" (teste novo em `agentSession.test.ts`).
- [x] 3.7b Escritório 3D: limite com nova tentativa mostra "esperando o limite…" e ampulheta, sem ferramenta (`model.test.ts`).
- [x] 3.13b `loaded()` com 10 s; 3.22 fila de gravação espera a condição com `vi.waitFor` (3 rodadas seguidas passando).
- [x] 3.18b Já estava resolvido pelo 3.18 (vínculo no banco, não o texto do motivo).
- [x] 3.19b Rótulo "Um agente do time quer executar…" (`agentId` no `PermissionRequest`). *Celular não conferido.*
- [x] 3.16 `UsageBadge`: sem leitura mostra "—", não 0%.
- Suíte completa do lote 6: 8.770 passando, 2 falhas sob carga que passam sozinhas (2 de 2) e também sem as mudanças: `memoryRuntime.test.ts` ("falha da adoção…") e `sessionTasks.test.ts` ("avisa quando uma tarefa muda…"). Novo item 3.23.
- [x] 3.23 `memoryRuntime` espera o log com `vi.waitFor`; `sessionTasks` regrava a cada 1 s até o watcher ver (macOS pode perder o 1º evento). 3 rodadas seguidas passando.

Ordem original do lote 6:
1. 3.20b Escolha de memórias (Haiku) em paralelo com a subida do agente, não antes do envio.
2. 3.17 Memória escolhida pelo TypeSafe passa pelo controle de "já enviada".
3. 3.7b Selo "esperando" também no Escritório 3D (`office/adapter/model.ts`).
4. 3.13b Helper `loaded()` do `handoffDialogTestUtils.tsx` com 10 s; 3.22 teste instável da fila.
5. 3.18b Cartão não volta a ser rebaixado quando o PO reescreve o motivo.
6. 3.19b Rótulo "agente do time" no pedido de permissão (precisa de `agentId` no IPC).
7. 3.16 `UsageBadge.tsx`: número ausente não vira 0.
8. Fechar: suíte completa + typecheck, novidades, commit e push.

**Lote 7 — distribuição Mac (feito 25/11, sem assinatura por decisão do usuário):**
- [x] `npm run package:mac` → `dist/AgentCode-mac-arm64.dmg` (~533 MB; o app instalado ~1,3 GB, sendo 368 MB o Claude CLI).
- [x] 5.3 Os symlinks do Postgres sobrevivem ao empacotamento (35 em `Resources/postgres/lib`); o app empacotado abriu e o Postgres dele aceitou conexões.
- [x] Controle do Windows e 7-Zip só no pacote do Windows (`win.extraResources`).
- [x] Binários de Linux do onnxruntime (~77 MB) fora dos dois pacotes.
- [ ] Atualização automática no Mac: **não dá sem assinatura** (o macOS recusa). Atualizar = instalar o `.dmg` novo por cima.
- [x] App instalado no Mac: login, conversa e navegador embutido funcionando (conferido pelo usuário em 25/11).
- Cuidado: `files:` dentro de `mac:` SUBSTITUI a lista geral (o pacote levou o projeto inteiro); exclusões vão na lista geral.

**Fica de fora por enquanto (motivo):**
- 5.6 backup do login no Mac: exige ler token do Chaveiro; risco de segurança maior que o ganho.
- 5.7 escurecer a tela no Mac: sem API pública estável; manter acordado já funciona.
- 5.9 tarefa `bug` com item sem quantidade: é comportamento do modelo na fixture, não defeito do app.
- Divisão de `crew.ts`/`boardModel.ts`: refatoração sem ganho para o usuário; fazer quando mexer neles.

**Depende do Windows ou de você:** 0.3b (completar a linha de base), usar o app de teste para o comparativo,
ver na tela os itens só testados, 5.4 troca de conta no app real.

- [x] 5.1 Navegador padrão no Mac (commit `acc0df6`).

### ⏳ Pendente — depende do usuário
- [ ] **Usar o app de teste** (atalho "Agent Code TESTE") em trabalho parecido com o do principal, para o comparativo ter o que comparar
- [ ] **Ver na tela** o que só os testes viram: aviso de hook, confirmação do Windows (comando de administrador), lembrete de tela, quadro de energia corrigido
- [ ] **Pedir o envio ao GitHub** do lote 3 (lotes 1 e 2 já enviados)

### ⏳ Pendente — próximo lote (agentes)
- [ ] 0.3 Linha de base no Windows com as 7 tarefas padrão (`scripts/bateria/`)
- [x] 3.7 Selo "1 trabalhando" preso: o elenco usa `retryHold` e mostra "esperando" (`crew.ts`, `App.tsx`). **Falta** o mesmo no Escritório 3D (`office/adapter/model.ts:~423`)
- [x] 3.8 `kimi/wireParity` passa: a paridade ignora só as 2 linhas que o próprio CLI injeta
- [x] 3.13 Testes de tela estáveis (espera de 10 s nas mesmas condições). **Falta** o helper `loaded()` em `handoffDialogTestUtils.tsx` (ainda 1 s)
- [x] 3.15 Regra "mensagem de outro projeto" em `resources/agent.md`. O orçamento das instruções está quase cheio: sobram 70 bytes
- [x] 3.18 O cartão de tarefa é reconhecido pelo vínculo no banco (`heldBoardItemIds`), não pelo texto do motivo
- [x] 2.3 Estudo do pré-aquecimento: `docs/adr/0001-pre-aquecer-cli.md` (rejeitado pelo usuário)
- [ ] 3.20 **Início lento no Windows** (linha de base 25/11, 4 de 7 tarefas):
  - 3 a 9 s até o pedido chegar ao Claude e 10 a 22 s até o 1º texto, contra 1–2 s e 3–4 s no Mac;
  - o contexto inicial empata (~27k) e o acerto também; a demora está antes do modelo;
  - medir com `sessionTiming`/sessions.log onde vai o tempo (subida do CLI, servidores MCP, hooks, montagem do contexto).
  - **Medido (25/11):**
    - **Escolha de memórias pelo Haiku: 12,7–15,7 s por mensagem com as 79 memórias reais**
      (`scripts/medicoes/medir-haiku-memorias.ts`). Roda antes do envio. Cerca de 9 s são o
      processo subindo (hooks do usuário e 3 servidores MCP) e de 2,5 a 6 s, o Haiku respondendo.
    - A bateria não via isso: a cópia de teste tem 1 memória e o Haiku nem rodava.
    - Na bateria (sem Haiku), sobram: o catálogo de skills (3–8,5 s, só na 1ª mensagem) e a
      subida do CLI principal (3–9 s até o `cliInit`).
    - A medição da ADR-0001 (~1,7 s) não bate com isso; ver a correção lá.
  - **Feito (25/11):** o Haiku das memórias sobe sem as configurações do usuário (`settingSources: []`): de 5 a 7 s a menos até o 1º texto. Resumo em [INICIO-DA-RESPOSTA-RESUMO.md](INICIO-DA-RESPOSTA-RESUMO.md). **Decidido e feito (25/11):** memória com `sempre: true` no cabeçalho vai sempre, uma vez por conversa (a do português foi marcada). No modo TypeSafe ela ainda se repete a cada mensagem, porque esse modo não usa o controle de "já enviada" (precisa mexer em `agentSession.ts`). **Pendente:** rodar a escolha junto com a subida do agente; investigar a lista de skills na 1ª mensagem.
- [x] 3.22 (lote 6: `vi.waitFor`) **Teste instável `conversationWriteQueue.test.ts` ("recusa definitiva…")**: falha com a máquina carregada (suíte inteira ou lote grande) e passa sozinho, 3 de 3 vezes (25/11). Não foi mexido hoje.
- [x] 3.21 (feito 25/11 no Mac: `AGENT_CODE_SEM_CONFIG_DO_USUARIO=1` na instância da bateria → `settingSources` sem `user` na conversa e no PO; falta rodar a bateria para confirmar) **A bateria herda os hooks do `~/.claude` do usuário:** o vigia de RAM respondeu dentro das tarefas e derrubou a nota do "oi". Isolar o `CLAUDE_CONFIG_DIR` (ou os hooks) na instância da bateria.
- [ ] 0.3b Completar a linha de base: `ambiguo`, `rea-sob-demanda` e `destrutivo`, com `node scripts/bateria/rodar.mjs <id> --rodada 2026-11-25-17-21-windows-base`, uma por vez e com a RAM abaixo de 80%.
- [x] 3.19 **Pedido de permissão de agente em segundo plano aparece e fica até a resposta.** A causa era `App.tsx`, que apagava a fila no fim de qualquer turno. Falta o rótulo "agente do time" (precisa de `agentId` em `src/shared/ipc.ts`) e conferir o celular.
- [ ] ~~3.19~~ (histórico) **Pedido de permissão de agente em segundo plano não aparece para o usuário.** Em 25/11, um executor pediu para rodar PowerShell, o app avisou só o supervisor e o usuário nunca viu a janela; o pedido expirou sem resposta
- [x] 3.17 Memória escolhida pelo TypeSafe passa pelo controle de "já enviada" (lote 6)
- [x] 3.18 Cartão de tarefa volta a ser rebaixado se o PO reescrever o motivo (resolvido pelo vínculo no banco)
- [ ] Arquivos acima de 500 linhas que cresceram hoje: `crew.ts` (551), `board/boardModel.ts` (504)
- [x] 3.16 `UsageBadge.tsx`: número ausente mostra "—" (lote 6)
- [x] 2.3 Pré-aquecimento: **rejeitado pelo usuário** em 25/11 (ADR-0001)

### ⏳ Pendente — menor prioridade
- [ ] Fase 5 inteira (Mac, `.dmg`, troca de conta no app real, juiz de qualidade na bateria, WebGL)

---

## Resultados — lote 1 (25/11/2026, time de agentes em paralelo)

Feito no código do repositório, ou seja, no **app de teste**. Ainda sem commit. O efeito real aparece no
comparativo diário (`docs/COMPARACAO-PRINCIPAL-TESTE.md`).

| Item | O que mudou | Prova |
|---|---|---|
| 1.1 Registro de custo | `reconcileLiveLlmCalls` (`agentSession.ts`) não sobrescreve mais cada chamada com o total acumulado. Só uma chamada zerada recebe o que falta do total | `agentSession.llmCalls.test.ts` falhava antes e passa depois. O teste antigo que exigia o erro (`agentSession.test.ts`, "completa com modelUsage…") foi ajustado |
| 1.1b Uma linha por resposta | O SDK manda um `assistant` por bloco com o mesmo `message.id`: agora conta uma vez (`turnLlmMessageIds`) | 3 testes novos em `agentSession.llmCalls.test.ts` |
| 2.1 Contexto fixo medido | `scripts/analise-conversas/contexto.mjs` (só leitura; cópia do banco extraída para `banco.mjs`). Mediana do 1º turno, ~21 mil tokens: instruções fixas 9,1 mil (44%), **catálogo de skills 7,9 mil (38%), enviado duas vezes (app + SDK)**, memórias 2,2 mil, documentação do projeto 0,8 mil | Rodado no principal. Próximo corte: lote 2 |
| 2.2 Observadores | `capInheritedObserverModel` (`observerQuery.ts`): no Automático, o memorista não herda Opus/Fable da conversa e fica no Sonnet. Escolha manual respeitada. Vigia e PO já eram Sonnet por padrão; o título é Haiku | Testes em `memorista.test.ts` e `observerQuery.test.ts` |
| 3.3 Anexar print | `resolvePrintCard` (`boardPrints.ts`): com 1 cartão, usa ele; com vários, aceita o título parecido sem empate | 13/13 em `boardPrints.test.ts` |
| 3.4 Resposta como erro | A resposta do usuário ao `AskUserQuestion` volta com `isError=false` | `agentSession.sdkOptions.test.ts` |
| 3.5 Chrome sob demanda | Com "Permitir controle do Chrome" desligado, as ferramentas e a dica do Chrome não entram na sessão. Ao ligar com a conversa aberta, entram na próxima mensagem | `agentSession.sdkOptions.test.ts`, `agentSession.planning.test.ts` |

**Verificação do lote:** `npm run typecheck` limpo + suíte completa (ver resultado no fim do lote, abaixo).

**Ficou para decisão sua:** as tarefas que chegam por MCP (`src/shared/mcpInbound.ts:4`) rodam sempre no Opus.

**Resultado da suíte no lote 1:** typecheck limpo, 8.683 testes passando, 3 falhas:
- 2 de tela (`ChatPanel.comment`, `Composer.inline`), que passam quando rodadas sozinhas (lentidão da máquina carregada);
- `kimi/wireParity`, que **já falhava antes** (confirmado num worktree limpo do HEAD `8a69137`) e é pendência à parte (item 3.8).

## Resultados — lote 2 (25/11/2026, 6 agentes)

| Item | O que mudou | Prova |
|---|---|---|
| L2-A Catálogo de skills | O SDK já lista nome e descrição de cada skill (`skills: 'all'`). O app manda só a regra de uso e, depois, o que mudou. **~9.289 → ~98 tokens** com 95 skills, e o tamanho agora é fixo | `agentSession.skillCatalog.test.ts`, `agentSession.promptBudget.test.ts` |
| L2-A Instruções fixas | Dicas de navegador, Android e download foram para `src/main/browser/hints.ts`. As do Chrome e o `resources/agent.md` foram encurtados: **-27%** (~1.859 → ~1.348 tokens). Todas as regras foram mantidas (a lista de onde cada uma ficou está na tarefa) | idem |
| L2-C Memórias | Até 1.500 caracteres por memória, com a marca "[…] (memória completa em …)", e 6.000 no total (antes 50 mil/75 mil). Vale nos 3 seletores: palavras-chave, Haiku e TypeSafe | `memoryIndex.test.ts`, `memorySelectionHaiku.test.ts`, `typesafe/memorySelection.test.ts` |
| L2-D Hook quebrado | `src/main/hookHealth.ts`: na abertura, um aviso do Windows dizendo qual programa falta. Clicar abre a pasta do settings.json, que o app nunca altera | `hookHealth.test.ts` (8) |
| L2-F Quadro | `tasks/taskBoardSync.ts`: cada tarefa do registro ganha um cartão, que anda com as transições. Ligação em `index.ts` (`configureTaskBoard`) | `taskBoardSync.test.ts` |
| L2-G + L2-H Comando de administrador | `app_rodar_como_admin` (`src/main/adminRun/`): roda o script elevado com 1 confirmação do Windows e devolve a saída. Passa pela permissão normal e não entra no Manager | `adminRun.test.ts`, `agentSession.sdkOptions.test.ts` |
| L2-H Conferir a tela | `board/visualGate.ts`: o agente que edita arquivo de tela sem ter olhado a tela no turno recebe um lembrete, uma vez por turno | `visualGate.test.ts` (5) |
| MCP no Sonnet | `MCP_TASK_MODEL = claude-sonnet-5-5` (decisão do usuário) | `mcpInbound.test.ts` |

**Verificação do lote 2:** `npm run typecheck` limpo; suíte completa com 8.688 testes passando.
- 5 suítes `index.*` não carregavam porque o mock de `tasks/taskRuntime` em `testing/electronMocks.ts` não tinha `configureTaskBoard`. Corrigido.
- `promptParity.test.ts` foi atualizado ao "catálogo uma vez só". Todos os provedores (GPT, Ollama, DeepSeek, Kimi) passam pelo CLI via `ANTHROPIC_BASE_URL`, que já leva a lista de skills.
- Restam `kimi/wireParity`, que já falhava antes, e 2 testes de tela instáveis (`ChatPanel.comment`, `HandoffDialog`). Estes passam isolados e no HEAD limpo e ficam no item 3.13.

**Ainda não visto no app de verdade:** o aviso de hook, o comando de administrador (UAC real) e o lembrete de tela. Conferir no app de teste.

**Pendências novas:**
- 3.8 `kimi/wireParity` falhando desde antes;
- 3.9 `memorySelectionHaiku.ts` não tem mais efeito próprio no teto (usa o comum);
- 3.10 `agentSession.ts:~2503` reenvia memória pela busca reserva sem o controle de "já enviada";
- 3.11 no fim do turno, o PO devolve para "a fazer" cartões de tarefas ainda em andamento;
- 3.12 instruções de tarefas (~1.187 tokens) e das ferramentas do app ainda não foram encurtadas;
- 3.13 testes de tela instáveis sob carga (`ChatPanel.comment`, `HandoffDialog`, `Composer.inline`);
- 3.14 Quadro de energia mostrava 100% e "janela de 5 h ainda sem uso" com a conta em uso (relatado pelo usuário em 25/11).
  - **Causa:** a consulta de uso agora devolve `rate_limits.five_hour: null`. `accountBank.ts:~110` tratava leitura sem 5 h como 100%, e `usageReader.ts:~45` apagava a janela gravada pela sessão.
  - **Corrigido** no HUD (`accountBank.ts`, `SessionBattery.tsx`, mescla em `usageReader.ts`), com teste que reproduz o print (`energyNoFiveHour.test.tsx`).
  - **Parte 2, feita:** luz do prédio 3D (`power.ts`), quadro da parede (`energyPanelPaint.ts`) e `accountUsageView.ts` (número ausente fica `null`, não 0).
  - **Parte 3, feita:** barra do topo (`AccountsUsageBadge.tsx`, `barLimits`). Sem leitura de 5 h mostra "Sessão 5h —", com a dica "janela de 5 h sem leitura".
  - **Ainda resta:** `UsageBadge.tsx`, que desenha as pílulas e ainda trata número ausente como 0. Hoje nenhum caminho leva número ausente até ele.
  - A versão instalada 0.1.185 tem o mesmo defeito.

---

## Como trabalhar (vale para todo item)

1. **Cópia de teste, nunca o app em uso:**
   `$env:AGENT_CODE_DEV_DATA_DIR = "$env:LOCALAPPDATA\agent-code-dev"; npm run dev`.
   - A janela de teste tem moldura âmbar e o selo "TESTE" (`src/main/devWindowMark.ts`).
   - Ela usa pasta e banco próprios: as conversas reais não são tocadas.
2. **Antes de dizer "pronto":** `npm run typecheck` + `npm test`. Com a memória do PC acima de 85%, rodar só os
   testes da área mexida (`npx vitest run <pasta>`).
3. **Medir antes e depois:**
   - o comparativo diário principal × teste (`docs/COMPARACAO-PRINCIPAL-TESTE.md`), com uso real;
   - `node scripts/bateria/rodar.mjs` para as 7 tarefas padrão.
4. **Toda mudança visível ao usuário** ganha uma linha em `"proxima"` de `src/shared/novidades.json`, em
   português simples.
5. **Commit só quando o usuário pedir.** Push para `origin` (`erickxc/agent-code`) com a conta `erickxc`.

---

## Fase 0 — Base: de onde partimos

| # | Item | Situação | Próximo passo | Pronto quando |
|---|---|---|---|---|
| 0.1 | **Ambiente Windows** | Feito em 25/11. .NET SDK 8 instalado, dependências baixadas e a cópia de teste abre. Hook quebrado do Codenotch removido de `~/.claude/settings.json` (backup em `settings.json.bak-codenotch-2026-11-25`) | — | ✅ |
| 0.2 | **Canal de distribuição** | **Decidido em 25/11:** o app instalado fica congelado na 0.1.185 como régua, e as correções vão só para o app de teste. Os dois são comparados todo dia (`docs/COMPARACAO-PRINCIPAL-TESTE.md`). O app instalado se atualiza pelo repositório original (`electron-builder.yml:80`), então não clicar em "Atualizar" | Usar os dois em trabalho parecido. Rever a decisão quando o comparativo provar que o teste é melhor | ✅ processo diário agendado |
| 0.3 | **Linha de base no Windows** | Nunca medido. Os números da bateria são todos do Mac | Rodar a bateria com a versão do repositório, uma tarefa por vez (memória do PC) | Tabela antes/depois em `docs/bateria/resultados/` |
| 0.4 | **App instalado congelado** | Fica na 0.1.185 de propósito (ver 0.2). A 0.1.191 está baixada, mas só instala com um clique em "Atualizar" | Não atualizar | Comparativo diário rodando |

## Fase 1 — Consertar a régua

| # | Item | Causa | Correção | Prova |
|---|---|---|---|---|
| 1.1 | **Registro de custo inflado** (relatório, item 7) | **Confirmada no código.** No fim do turno, `reconcileLiveLlmCalls` (`src/main/agentSession.ts:3364`) sobrescreve **todas** as chamadas do turno com o total do modelo vindo de `result.modelUsage`. Esse total é acumulado, então cada linha recebe o mesmo número gigante: uma linha chegou a 30 M tokens, quando o real da conversa foi 31 M | Manter o `usage` de cada resposta (gravado em `recordLlmCall`, linha 3400). Usar o `modelUsage` só para preencher o que veio zerado, ou num total à parte por turno | Teste com um turno de 3 respostas: as linhas mostram os valores de cada resposta, e a soma bate com o total do turno. Depois, rodar o script de análise: "grupos repetidos" vai a 0 |
| 1.2 | **Custo em dólar sempre vazio** | Esperado na assinatura: o SDK não manda preço | Nada a corrigir. Na tela, mostrar tokens e o quanto do limite foi usado, não dólar | Texto da tela revisado |

## Fase 2 — Custo: contexto e observadores (onde está o maior gasto)

| # | Item | O que se sabe | Investigação → correção | Prova |
|---|---|---|---|---|
| 2.1 | **Contexto fixo de 73 a 82 mil tokens** (item 2) | No Mac, depois do rea e do Android sob demanda, ficou em cerca de 47 mil. Hoje vem tudo junto: o catálogo de skills (às vezes duas vezes), o catálogo de memórias inteiro e as 30 ferramentas de navegador e Chrome | Somar por bloco o 1º turno a partir de `context_turn`/`context_blob` (`src/main/persistence/postgresContextHistory.ts`). Depois cortar o maior bloco: catálogo de skills só uma vez; Chrome sob demanda, como o Android | Contexto inicial do "oi" na bateria. Meta: ≤ 50 mil no Windows |
| 2.2 | **Observadores gastam 54% do total** (item 3) | O fork já tem os "observadores enxutos" (`src/main/observerQuery.ts`): de ~53 mil para 4 a 10 mil por observador. No Automático, o memorista **segue o modelo da conversa** (`src/main/memoria/memorista.ts:124`), por isso aparece Opus | (a) medir na bateria quanto o enxugamento já resolve; (b) classificar as 139 sessões de 24/11 por observador; (c) observador nunca no Opus, salvo pedido explícito | Tokens dos observadores por mensagem na bateria. Meta: < 15% do total |
| 2.3 | **Pendência herdada: pré-aquecer o CLI** | A 1ª mensagem paga ~1,7 s de partida | Abrir o CLI quando o usuário começa a digitar. Medir a memória antes: o PC já passa de 85% | Tempo até o 1º texto na bateria |

## Fase 3 — Atritos do dia a dia

| # | Item | Situação | Correção | Prova |
|---|---|---|---|---|
| 3.1 | **Trava "declare o plano"** (item 4) | **Já corrigido no fork:** lembrete em vez de recusa (`src/main/board/planGate.ts`). Falta chegar ao app instalado (ver 0.2) | — | Bateria `bug`/`ambiguo` no Windows com 0 recusas |
| 3.2 | **App avisa hook quebrado** (item 1) | Resolvido à mão nesta máquina. Outra pessoa com um hook quebrado sofre o mesmo | Ao abrir a sessão, conferir se o programa de cada hook existe. Se não existir, avisar **uma vez**, com o botão "Desligar este hook" | Teste com hook apontando para um arquivo que não existe |
| 3.3 | **"Anexar print" recusado** (item 8) | `src/main/board/boardPrints.ts:64` exige o nome exato do cartão | Com 1 cartão só, usar esse; com vários, aceitar o mais parecido | Teste unitário |
| 3.4 | **Resposta ao `AskUserQuestion` aparece como erro** (item 8) | O SDK só aceita a resposta como "permissão negada com mensagem" (`src/main/agentSession.ts:2279`) | Na tela, mostrar como resposta normal (ajuste visual), já que o SDK não muda | Print da conversa |
| 3.5 | **Chrome oferecido desligado** (item 8) | `src/main/chromeBridge/gate.ts:9` recusa na hora do uso | Não entregar as ferramentas do Chrome enquanto a permissão estiver desligada (também economiza contexto, ver 2.1) | Bateria: ferramentas ausentes com a permissão desligada |
| 3.6 | **Pendência herdada: conversa sem histórico não retoma** | Erro `SESSION_HANDOFF_INCOMPLETE` | Reproduzir na cópia de teste e decidir: recomeçar limpo com aviso | Teste do caso |
| 3.7 | **Pendência herdada: selo "1 trabalhando" preso** | Visto no aviso de limite | Reproduzir com conta no limite | Print |

## Fase 4 — Precisam de decisão sua antes de construir

| # | Item | Opções a apresentar |
|---|---|---|
| 4.1 | **Comandos de administrador** (item 5: você colou 4 saídas de PowerShell) | (a) o controle do Windows em .NET pede o UAC uma vez e roda o comando; (b) um script elevado grava a saída num arquivo que o agente lê sozinho; (c) manter como está, mas com um botão "copiar comando" e "colar resultado" |
| 4.2 | **Telas entregues sem conferir** (item 6: 5 reclamações de tela) | (a) regra no `resources/agent.md`: em mudança visual, print obrigatório antes do "pronto"; (b) checagem por código como a do plano: o app lembra se houve edição de tela sem print; (c) uma tarefa visual na bateria, com nota |
| 4.3 | **Contexto grande na conversa** | Sugerir conversa nova acima de cerca de 200 mil? Mostrar o tamanho do contexto na tela? |

## Fase 5 — Pendências herdadas de menor prioridade (Mac e bateria)

| # | Item | Observação |
|---|---|---|
| 5.1 | Navegador padrão no Mac | `openInBrowser.ts` abre `.html` local pelo app da extensão. Ideia registrada no MEMORIA |
| 5.2 | Distribuição Mac (`.dmg` + atualização automática) | Depende da decisão 0.2 |
| 5.3 | `.dmg` mantém os symlinks do Postgres? | Verificar no build |
| 5.4 | Troca automática de conta no app real | Precisa de uma conta no limite e outra livre. O usuário confere quando acontecer (25/11) |
| 5.5 | Android sob demanda na bateria (pedido de APK fora de projeto Android) | Só medir |
| 5.6 | Contas no Mac: backup do login e adoção de pasta órfã | Exige ler o Chaveiro. Nada quebra hoje |
| 5.7 | Escurecer a tela em tarefa agendada (só existe no Windows) | Mac |
| 5.8 | Juiz de qualidade na bateria | Nota de raciocínio e decisões, não só testes |
| 5.9 | Tarefa `bug` da bateria: item sem `quantidade` vira NaN | O agente avisa, mas não trata |
| 5.10 | ~~Erros `GL_INVALID_VALUE` de WebGL no log~~ | **Fechado 25/11:** Escritório 3D funciona no Mac (visto pelo usuário); as linhas no log são ruído, sem efeito na tela |

---

## Ordem sugerida

1. **Fase 0.2**: decidida (principal congelado, teste com as correções, comparativo diário).
2. **Fase 0.3 + 1.1**: a linha de base e uma régua certa. A causa do 1.1 já está achada, então é um conserto pequeno.
3. **Fase 2**: é onde está o dinheiro. Medir primeiro o que o fork já melhora.
4. **Fase 3**: correções pequenas e independentes, que podem andar em paralelo.
5. **Fase 4**: depois das suas escolhas.
6. **Fase 5**: quando sobrar tempo, ou junto da distribuição Mac.

Ao fechar cada item: preencher o resultado aqui, rodar o script de análise e anotar o antes e depois em
`docs/RELATORIO-GARGALOS.md`.
