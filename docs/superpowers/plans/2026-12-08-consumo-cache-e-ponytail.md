# Consumo de tokens (cache e histórico) + Ponytail automático — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reduzir o que o Agent Code lê e escreve no cache a cada mensagem, medir antes e depois, e instalar o plugin Ponytail sozinho em toda máquina e conta.

**Architecture:** Três alavancas medidas uma a uma pelo monitor (`scripts/cache-monitor.py`): compactar mais cedo nos modelos de 1M (o histórico é o que mais pesa), busca de ferramentas sob demanda para encolher o prefixo de cada conversa nova, e nada de mudança sem número antes/depois. O Ponytail é instalado pelo CLI embutido na pasta de configuração da máquina; as contas extras já compartilham `plugins/` por link e copiam `settings.json`.

**Tech Stack:** Electron + TypeScript (vitest), CLI embutido do `@anthropic-ai/claude-agent-sdk` (0.3.337), Python 3 só no monitor.

**Spec:** este documento, seção "Diagnóstico" (análise de 08/12/2026 nas transcrições do app).

## Diagnóstico (o que os números mostraram)

Fonte: transcrições das contas do app (`%APPDATA%\agent-code-*\agent-code-local\claude-accounts\*\projects\**\*.jsonl`), 1.878 pedidos à API, 349 mensagens do usuário.

| Medida | Valor | Leitura |
|---|---|---|
| Pedidos por mensagem do usuário | 5,4 | cada chamada de ferramenta é um pedido novo |
| Lido do cache por pedido (média) | 172 mil | o histórico inteiro volta a cada pedido |
| Lido por mensagem do usuário | ~930 mil | 5,4 × 172 mil |
| Escrito no 1º pedido de conversa nova (mediana) | 53 mil (nov) / 67 mil (dez) | prefixo: sistema + ferramentas + agentes + memória |
| Contexto máximo por conversa | mediana 97 mil, p90 173 mil, maior 371 mil | a compactação de 500 mil nunca dispara |
| Quebras de cache | 4 em 1.878 pedidos (0,8 M escritos) | **não** é a causa |

Conclusão: o cache funciona. O consumo vem do **tamanho do histórico relido a cada pedido** e do **prefixo escrito a cada conversa nova**. As injeções por mensagem já foram cortadas em 06/12 (`73aac262`); `PROJECTS_ON_THIS_MACHINE` e os assuntos de `OUTRAS_CONVERSAS` já só vão quando mudam. TTL de cache: quebras só depois de mais de 1 h parado, então o cache de 1 h já está em uso — `ENABLE_PROMPT_CACHING_1H` fica de fora.

## Global Constraints

- Base: `origin/main` (erickxc) juntado com `original/main` (Matheus 0.1.248) — Task 0.
- Arquivos abaixo de 500 linhas; `agentSession.ts` já passa disso: só tocar a linha do `env` (`agentSession.ts:1578`).
- TODA mudança no app adiciona uma linha em `"proxima"` de `src/shared/novidades.json`, em português simples, sem nome de arquivo nem jargão.
- Depois de cada task: `npm run typecheck` e `npm test`; antes de commitar o fim do plano: `npm run build`.
- Commits SEM `Co-Authored-By` (regra do `AGENTS.md`; `.claude/settings.json` não define `attribution.commit`).
- Rotas que não são Anthropic (Kimi, OpenAI/Codex, DeepSeek, Ollama) não recebem nenhuma variável nova.
- Nenhuma mudança de consumo entra sem a medição antes/depois registrada em `docs/REDUCAO-CONSUMO-INJECOES.md`, seção nova "12. Cache e histórico (08/12)".

## Review Focus

1. **Sem internet ou GitHub fora do ar ao abrir o app:** a instalação do Ponytail falha em silêncio, o app abre normal e tenta de novo na próxima abertura (nada de janela de erro).
2. **Usuário desligou o Ponytail de propósito** (`enabledPlugins["ponytail@ponytail"] === false`): o app não religa nem reinstala.
3. **Conta extra com `plugins/` ligado à pasta da máquina:** a checagem por conta vê o plugin já instalado e não roda o CLI de novo.
4. **Valor de compactação inválido na configuração** (texto, negativo, 0, acima de 500 mil): cai no padrão de 200 mil, nunca desliga a compactação.
5. **Conversa já acima do novo limite ao atualizar o app:** compacta no próximo pedido, uma vez só (o CLI decide pela janela; o teste prende a janela, não o laço).

---

### Task 0: Base do trabalho — juntar a main do Erick com a do Matheus

**Files:**
- Modify (conflitos): `package.json`, `src/renderer/src/App.tsx`, `src/renderer/src/components/MainTabs.tsx`, `src/renderer/src/components/RightPaneTabs.test.tsx`, `src/renderer/src/painelDireito/modelo.ts`, `src/renderer/src/painelDireito/personalizarPainel.css`, `src/shared/novidades.json`

**Interfaces:**
- Produces: branch `erick` contendo `origin/main` + `original/main`; todas as tasks seguintes partem dela.

- [ ] **Step 1:** `git fetch origin original && git checkout erick && git merge origin/main` (a `erick` já está em `original/main` 0.1.248).
- [ ] **Step 2: Resolver os 7 conflitos com esta regra:** painel da direita, Quadro e abas (`painelDireito/*`, `RightPaneTabs*`, `MainTabs.tsx`, `App.tsx`) — manter o lado do Erick e trazer do Matheus só a personalização das abas do topo onde não colide; `package.json` — versão `0.1.248` e a união das dependências; `novidades.json` — união das linhas, sem duplicar.
- [ ] **Step 3:** `npm install`, depois `npm run typecheck` e `npm test`. Esperado: tudo verde (a falha conhecida `modelo de 1M compacta passando de 500k` muda na Task 2).
- [ ] **Step 4: Commit** `merge: main do Erick (redução de consumo, tarefas, quadro) sobre a 0.1.248 do Matheus`.

### Task 1: Monitor por mensagem + medição de base

**Files:**
- Modify: `scripts/cache-monitor.py`
- Create: `scripts/test_cache_monitor.py`
- Modify: `docs/REDUCAO-CONSUMO-INJECOES.md` (seção 12)

**Interfaces:**
- Produces: `resumo_por_mensagem(caminho: str) -> dict` com chaves `pedidos`, `mensagens`, `pedidos_por_mensagem`, `lido_por_mensagem`, `escrito_primeiro`; CLI `python scripts/cache-monitor.py --resumo [--desde AAAA-MM-DD]` imprime a média dessas chaves sobre as conversas do app. As Tasks 2, 3 e 5 usam este comando para o antes/depois.

- [ ] **Step 1: Escrever o teste** `test_resumo_por_mensagem` em `scripts/test_cache_monitor.py`: gera um `.jsonl` temporário com 2 mensagens do usuário (texto), 3 pedidos do assistente (o 1º repetido em duas linhas com o mesmo `usage`) e 1 `tool_result`; afirma `pedidos == 3`, `mensagens == 2`, `pedidos_por_mensagem == 1.5`, `escrito_primeiro` igual ao `cache_creation_input_tokens` do 1º pedido.
- [ ] **Step 2:** `python -I scripts/test_cache_monitor.py` — Esperado: FAIL (`resumo_por_mensagem` não existe).
- [ ] **Step 3: Implementar** `resumo_por_mensagem` reaproveitando `pedidos_da_sessao`; mensagem do usuário = registro `type == "user"` cujo `content` é texto ou tem bloco `text` (não conta `tool_result`). `--desde` filtra pelo `timestamp` do 1º pedido.
- [ ] **Step 4:** teste passa.
- [ ] **Step 5: Medição de base:** `python scripts/cache-monitor.py --resumo --desde 2026-12-01`; registrar a saída na seção 12 do doc, com data e versão do app.
- [ ] **Step 6: Commit** `feat(monitor): resumo por mensagem e linha de base do consumo`.

### Task 2: Compactar mais cedo nos modelos de 1M (configurável)

**Files:**
- Modify: `src/main/agents/sessionTuning.ts:36-49`
- Modify: `src/main/agents/sessionTuning.test.ts`
- Modify: `src/main/config.ts` (campo novo em `AppConfig`, padrão e leitura)
- Modify: `src/shared/novidades.json`

**Interfaces:**
- Produces: `LARGE_CONTEXT_COMPACT_AT_PADRAO = 200_000`; `compactarEm(valor: unknown): number` (devolve o valor se for inteiro entre `100_000` e `500_000`, senão `200_000`); `autoCompactWindowFor(contextLimit: number, compactAt = LARGE_CONTEXT_COMPACT_AT_PADRAO): number`; `autoCompactEnv(model: string | undefined, compactAt?: number)`. `AppConfig.consumo = { compactarEm: number }`, padrão `{ compactarEm: 200_000 }`.

- [ ] **Step 1: Atualizar/escrever os testes** em `sessionTuning.test.ts`:
  - `modelo de 1M: janela 220k por padrão, o CLI desconta 20k e dispara em 200k` → `autoCompactWindowFor(1_000_000) === 220_000`.
  - `modelo de 1M com valor configurado` → `autoCompactWindowFor(1_000_000, 300_000) === 320_000`.
  - `modelo menor: o próprio limite` (mantido) → `autoCompactWindowFor(200_000) === 200_000`.
  - `compactarEm rejeita valor inválido` → `compactarEm('x')`, `compactarEm(-1)`, `compactarEm(0)`, `compactarEm(900_000)`, `compactarEm(150_000.5)` todos `=== 200_000`; `compactarEm(300_000) === 300_000`.
- [ ] **Step 2:** `npx vitest run src/main/agents/sessionTuning.test.ts` — Esperado: FAIL.
- [ ] **Step 3: Implementar** em `sessionTuning.ts` e ligar em `agentSession.ts:1578`: `autoCompactEnv(this.opts.model, compactarEm(loadConfig().consumo?.compactarEm))`. O teto do handoff (`stageCompaction.ts`, 600k) não muda.
- [ ] **Step 4:** testes passam; `npm run typecheck` e `npm test` verdes.
- [ ] **Step 5: Novidade:** "Conversas longas agora se resumem mais cedo, gastando bem menos do seu limite a cada mensagem."
- [ ] **Step 6: Medição:** usar o app com uma conversa longa (mais de 30 mensagens) e rodar `--resumo --desde <hoje>`; registrar na seção 12. Critério: `lido_por_mensagem` cai nas conversas que passam de 200 mil.
- [ ] **Step 7: Commit** `feat(consumo): compacta em 200k nos modelos de 1M, configurável`.

### Task 3: Prefixo menor — ferramentas sob demanda (busca de ferramentas)

**Files:**
- Modify: `src/main/agents/sessionTuning.ts`
- Modify: `src/main/agents/sessionTuning.test.ts`
- Modify: `src/main/agentSession.ts:1578` (só a linha do `env`)
- Modify: `src/shared/novidades.json`

**Interfaces:**
- Consumes: `autoCompactEnv` da Task 2.
- Produces: `toolSearchEnv(transporte: 'anthropic' | 'outro'): Record<string, string>` → `{ ENABLE_TOOL_SEARCH: 'true' }` para `'anthropic'`, `{}` para o resto.

- [ ] **Step 1: Confirmar o valor aceito pelo CLI embutido:** com o app fechado, rodar uma sessão curta via `claude.exe -p "oi"` com `ENABLE_TOOL_SEARCH=true` e outra sem, na mesma pasta de projeto, e comparar `cache_creation_input_tokens` do 1º pedido no `.jsonl`. Se não houver diferença, testar `auto`. Se nenhum valor reduzir o prefixo, **parar esta task** e registrar na seção 12.
- [ ] **Step 2: Escrever os testes** `toolSearchEnv liga a busca só na rota Anthropic` → `toolSearchEnv('anthropic')` igual a `{ ENABLE_TOOL_SEARCH: '<valor do Step 1>' }`; `toolSearchEnv('outro')` igual a `{}`.
- [ ] **Step 3:** teste falha; implementar; ligar em `agentSession.ts:1578` com `kimiOn || openaiOn ? 'outro' : 'anthropic'`.
- [ ] **Step 4:** `npm run typecheck` e `npm test` verdes.
- [ ] **Step 5: Medição:** 5 conversas novas no app; `--resumo --desde <hoje>`. Critério para manter: `escrito_primeiro` cai pelo menos 20% contra a base. Se não cair, reverter o commit e registrar.
- [ ] **Step 6: Novidade:** "Cada conversa nova começa mais leve: as ferramentas só entram quando o agente precisa delas."
- [ ] **Step 7: Commit** `feat(consumo): ferramentas sob demanda nas conversas Claude`.

### Task 4: Ponytail instalado sozinho

**Files:**
- Create: `src/main/plugins/ponytail.ts`
- Create: `src/main/plugins/ponytail.test.ts`
- Modify: `src/main/index.ts` (dentro do `app.whenReady().then(...)`, linha ~3836)
- Modify: `src/shared/novidades.json`

**Interfaces:**
- Consumes: `claudeCliPath()` (`src/main/claudeCli.ts`), `machineConfigDir()` (`src/main/accounts/accountDirs.ts`), `AccountRegistry.list()` e `configDirOf(id)` (`src/main/accounts/registry.ts`).
- Produces:
  - `PONYTAIL_ID = 'ponytail@ponytail'`, `PONYTAIL_MARKETPLACE = 'DietrichGebert/ponytail'`
  - `estadoPonytail(configDir: string): 'instalado' | 'desligado' | 'ausente'` — lê `plugins/installed_plugins.json` (chave em `plugins`) e `settings.json` (`enabledPlugins[PONYTAIL_ID] === false` → `'desligado'`); arquivo ausente ou JSON inválido conta como `'ausente'`.
  - `type RodarCli = (args: string[], env: NodeJS.ProcessEnv) => Promise<{ code: number; stderr: string }>`
  - `garantirPonytail(configDir: string, rodar: RodarCli): Promise<'ja-instalado' | 'desligado' | 'instalado' | 'falhou'>` — `'ausente'` roda `plugin marketplace add PONYTAIL_MARKETPLACE` e `plugin install PONYTAIL_ID` com `CLAUDE_CONFIG_DIR=configDir`; qualquer `code !== 0` ou exceção → `'falhou'` com `console.warn('[ponytail] …')`, sem lançar.
  - `garantirPonytailEmTudo(dirs: string[], rodar: RodarCli): Promise<void>` — remove repetidos (`path.resolve` em minúsculas no Windows) e roda em série.

- [ ] **Step 1: Confirmar os comandos no CLI embutido:** `& <claudeCliPath> plugin --help` e `plugin marketplace --help`. Se os nomes forem outros, usar os reais nas Interfaces e nos testes.
- [ ] **Step 2: Escrever os testes** em `ponytail.test.ts` (pasta temporária, `rodar` falso que grava as chamadas):
  - `já instalado não chama o CLI` → `installed_plugins.json` com `PONYTAIL_ID`; resultado `'ja-instalado'`; 0 chamadas.
  - `desligado pelo usuário não reinstala` → `settings.json` com `enabledPlugins: { 'ponytail@ponytail': false }`; resultado `'desligado'`; 0 chamadas.
  - `ausente instala com a pasta da conta` → 2 chamadas, na ordem `['plugin','marketplace','add','DietrichGebert/ponytail']` e `['plugin','install','ponytail@ponytail']`, ambas com `env.CLAUDE_CONFIG_DIR === dir`; resultado `'instalado'`.
  - `falha do CLI não lança` → `rodar` devolve `{ code: 1, stderr: 'offline' }`; resultado `'falhou'`.
  - `JSON quebrado conta como ausente` → `installed_plugins.json` com `{`; resultado `'instalado'`.
  - `pastas repetidas rodam uma vez` → `garantirPonytailEmTudo([dir, dir.toUpperCase()])` no Windows faz 2 chamadas, não 4.
- [ ] **Step 3:** `npx vitest run src/main/plugins/ponytail.test.ts` — Esperado: FAIL.
- [ ] **Step 4: Implementar** `ponytail.ts`; `rodar` real usa `execFile(claudeCliPath(), args, { env: { ...process.env, ...env }, timeout: 120_000, windowsHide: true })`.
- [ ] **Step 5: Ligar no boot** em `index.ts`, sem `await` no caminho da janela: `void garantirPonytailEmTudo([machineConfigDir(), ...contas.map(configDirOf).filter(Boolean)], rodarCli)`. Contas com `plugins/` ligado à pasta da máquina caem em `'ja-instalado'` depois da primeira.
- [ ] **Step 6:** `npm run typecheck` e `npm test` verdes.
- [ ] **Step 7: Verificação real:** renomear temporariamente `plugins/installed_plugins.json` de uma conta de teste, abrir o app (sem `ELECTRON_RUN_AS_NODE`), conferir que o arquivo volta com `ponytail@ponytail` e que uma conversa nova mostra o "PONYTAIL MODE ACTIVE" no contexto. Medir com `--resumo`: o SessionStart do Ponytail acrescenta ~1,5 mil tokens ao prefixo — registrar na seção 12.
- [ ] **Step 8: Novidade:** "O modo Ponytail (respostas e código mais enxutos) agora vem instalado e ligado sozinho em todas as suas contas."
- [ ] **Step 9: Commit** `feat(plugins): instala o Ponytail sozinho na máquina e nas contas`.

### Task 5: Fechamento — build e comparação final

**Files:**
- Modify: `docs/REDUCAO-CONSUMO-INJECOES.md` (seção 12, quadro antes/depois)

- [ ] **Step 1:** `npm run typecheck`, `npm test`, `npm run build` — Esperado: os três verdes.
- [ ] **Step 2:** depois de um dia de uso normal, `python scripts/cache-monitor.py --resumo --desde <data da instalação>`; montar o quadro antes/depois (pedidos por mensagem, lido por mensagem, escrito no 1º pedido) na seção 12.
- [ ] **Step 3: Critério de "voltou ao normal":** `lido_por_mensagem` pelo menos 40% abaixo da base da Task 1. Se não chegar, a próxima alavanca é reduzir os 5,4 pedidos por mensagem (medir quais são ferramentas e quais são ajudantes) — fica registrada como pendência, fora deste plano.
- [ ] **Step 4: Commit** `docs(consumo): comparação antes/depois do cache e do histórico`.

### Task 4b: Botão nas Configurações para ligar/desligar o Ponytail (pedido do usuário em 08/12)

**Files:**
- Modify: `src/shared/ipc.ts` (`AppConfig.ponytailLigado: boolean`, padrão `true`; canal `ponytailInstalar`), `src/shared/api.ts`, `src/preload/index.ts`, `src/main/config.ts`, `src/main/persistence/{configData,inventory,keyRegistry}.ts`, `src/main/backup/keyInventory.ts` (a chave nova, no padrão de `manterAcordadoTarefas`)
- Modify: `src/main/agents/sessionTuning.ts` (`pluginsDesligados(ponytailLigado)` no lugar da constante), `src/main/agentSession.ts` (a sessão sobe com `enabledPlugins: pluginsDesligados(loadConfig().ponytailLigado)`), `src/main/index.ts` (instalador do boot só roda com a escolha ligada; registra `registerPonytailIpc`)
- Create: `src/main/plugins/ponytailIpc.ts`, `src/renderer/src/ui/settings/PonytailSection.tsx` (montada em `SkillsTab.tsx`)

**Decisões:** a escolha vale só para o app (camada flag da sessão, como o superpowers), sem escrever no `settings.json` do Claude Code do terminal. Vale para conversas novas. Ligar baixa o plugin se faltar; desligar não apaga nada. `ponytailLigado` ausente (config antiga) = ligado.

- [x] Testes: `sessionTuning.test.ts` (`pluginsDesligados`), `agentSession.test.ts` (a sessão nova sobe com o Ponytail desligado), `ponytailIpc.test.ts`, `PonytailSection.test.tsx`, `keyRegistry.test.ts`.
- [ ] Ver a tela na versão de teste (dev) antes de qualquer release.

