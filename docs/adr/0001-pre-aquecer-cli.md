# ADR-0001: Pré-aquecer o CLI do Claude ao digitar

**Data**: 2026-11-25
**Status**: rejeitado (25/11/2026 — o usuário decidiu não pré-aquecer, independentemente da memória do PC)
**Decisores**: supervisor do time (pendência L5-C 2.3); estudo feito pelo executor

> **Correção (25/11/2026, depois da decisão)**: a medição abaixo (~1,7 s para o CLI ficar
> pronto) **não representa o uso real** e a decisão foi tomada em cima dela. Medido com as
> 79 memórias reais do usuário (`scripts/medicoes/medir-haiku-memorias.ts`), o processo do
> Haiku que escolhe memórias leva **12,7–15,7 s por mensagem**, e roda **antes** do envio:
> ~2,3 s até o processo subir, ~1 s dos 3 hooks do usuário, `system/init` só em ~9 s
> (3 servidores MCP carregados), e 2,5–6 s de resposta do Haiku. A bateria também não pegava
> isso: a cópia de teste tem 1 arquivo de memória, então o Haiku nunca rodava (5–15 ms).
> Ainda não está explicado por que esta medição deu ~1,7 s e a do Haiku ~9 s até o init.
> A decisão de não pré-aquecer deve ser revista pelo usuário com esses números.

## Contexto

Quando a conversa não tem sessão viva (o app acabou de abrir, ou a conversa foi aberta
agora), o primeiro envio chama `agent:start`. `AgentSession.start()` cria o
`query()` do SDK e retorna sem esperar o CLI (`src/main/agentSession.ts:1670`). Por isso
quem paga a subida do `claude.exe` é a primeira mensagem: o processo sobe, lê
as configurações e liga os servidores MCP do usuário antes de responder.
A pendência (docs/MEMORIA-E-PENDENCIAS.md:53-54, docs/PLANO-CORRECOES.md:56) pergunta
se vale subir esse processo enquanto a pessoa ainda digita.

Restrições que pesam:
- **RAM**: este PC tem 15,4 GB, e nas medições o uso ficou entre 77 e 84% antes de
  qualquer sessão nova.
- **Lease**: o lease protege um turno ativo, não uma conversa ociosa
  (docs/postgresql-persistence.md:38-43). `agent:start` toma o lease
  (src/main/index.ts:2731), e `agent:send` o retoma se faltar (index.ts:3006-3007).
- **Conta**: a conta é escolhida em `agent:start` (`resolveSessionAccount`,
  index.ts:2701) e entra no processo pelo env `CLAUDE_CONFIG_DIR`
  (agentSession.ts:1391). Fica fixa até o processo acabar.
- **Modelo e esforço**: são fixos por sessão. Se mudarem antes do envio, o app
  já substitui a sessão (`session-replaced` 'config'). No modo Automático, o modelo
  depende do texto da mensagem (`revalidatesAuto`/`autoPromptFor`, App.tsx:3010).
- **Saída da conversa**: se a pessoa sair, a sessão aquecida não pode ficar presa
  ocupando RAM nem lease.

## Medição (feita neste PC, sem abrir o app e sem enviar prompt)

**Como foi medido**:
- Node v24.19.0 rodando o SDK 0.3.331 instalado no projeto, com o CLI empacotado
  (`node_modules/@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe`), o mesmo de
  `claudeCliPath()`.
- `query()` recebeu um prompt assíncrono que nunca entrega mensagem, com
  `cwd=%TEMP%` e `persistSession:false`.
- Mediu-se o tempo até `q.initializationResult()` resolver (o CLI pronto para
  receber o turno) e, nesse instante, a memória da árvore de processos.
- Depois, `abort`. Nenhum processo filho ficou vivo.
- As fontes de configuração foram as do app (`settingSources: ['user','project','local']`,
  agentSession.ts:1465).

| Rodada | RAM do sistema antes | `query()` retorna | CLI pronto (init) | `claude.exe` working set | `claude.exe` privada |
|---|---|---|---|---|---|
| 1 (fria) | 78,4% | 19 ms | 1951 ms | 214 MB | 474 MB |
| 2 | 80,4% | 19 ms | 1568 ms | 237 MB | 492 MB |
| 3 | 76,8% | 20 ms | 1529 ms | 236 MB | 459 MB |
| **Média** | | | **~1,68 s** | **~229 MB** | **~475 MB** |

**A árvore inteira usa cerca de 590–600 MB de working set** (597 MB na rodada 2 e 590 MB
na rodada 3), porque o CLI também sobe os
servidores MCP das configurações do usuário:
- powerbi-modeling-mcp: wrappers Node de 108 e 56 MB, mais o exe de 108–113 MB;
- up2DateCli: 41 MB;
- os processos conhost/cmd.

Na RAM do sistema, a diferença entre antes e depois variou de -1,2 a +4,5 pontos.
Isso é ruído: outros processos mudam no meio.

**Fora da medição**:
- os servidores MCP que o app cria dentro do processo por conversa
  (agentSession.ts:1126-1223);
- hooks, `resume` de conversa longa e agentes.

Na sessão real a subida tende a ser igual ou um pouco maior que a medida.

## Opções

### 1. Não fazer nada
- **Prós**: custo zero; nenhum processo ocioso; nenhum risco com lease ou conta.
- **Contras**: a primeira mensagem de uma conversa sem sessão viva continua levando
  cerca de 1,5–2,0 s a mais.
- **Por que não**: o ganho é perceptível e dá para obtê-lo sem gastar RAM à toa
  (opção 3).

### 2. Pré-aquecer ao focar o compositor
- **Prós**: é o sinal mais cedo, e o CLI já está pronto quando o primeiro caractere sai.
- **Contras**: o foco acontece em toda abertura ou troca de conversa
  (`onFocusCapture`, Composer.tsx:1277), inclusive só para ler. Cada foco sobe cerca
  de 590 MB que muitas vezes não serão usados. Trocar de conversa várias vezes gera
  subidas e encerramentos em série.
- **Por que não**: neste PC, entre 77 e 84% de RAM, o desperdício é alto demais para
  ganhar algumas centenas de ms além da opção 3.

### 3. Pré-aquecer no primeiro caractere digitado (recomendada)
- **Prós**: o sinal já existe: `useHasTextSignal` → `onHasTextChange` →
  `onComposerHasText` (Composer.tsx:274, ChatPanel.tsx:664). Ele dispara uma vez
  quando o texto passa de vazio para não vazio, e indica intenção real de enviar.
  Digitar uma frase leva mais que 1,7 s, então o CLI fica pronto antes do Enter na
  maioria dos casos. O caminho reaproveita o `connect(conv)` idempotente do renderer
  (App.tsx:2571-2639) e o `startAgentSession` (index.ts:2597), sem um caminho novo de
  sessão.
- **Contras**:
  - gasta cerca de 590 MB quando a pessoa digita e desiste;
  - mudar modelo, esforço ou conta depois de digitar custa uma substituição de
    sessão, que já existe;
  - exige guardas (abaixo).
- **Riscos**: o lease fica tomado sem turno; a sessão fica órfã se a pessoa sair. Os dois
  são cobertos pelas guardas.

### 4. Manter sempre 1 CLI ocioso (`prewarm()` do SDK)
- **Prós**: elimina a subida até na primeira conversa após abrir o app.
- **Contras**:
  - `prewarm()`/`SpareProcess` está em alfa (sdk.d.ts:2974-3052, 10364) e serve uma
    vez só.
  - Na reivindicação dá para trocar só cwd, diretórios extras, modelo, modo de
    permissão, tokens de raciocínio, uma camada de settings (esforço), o
    `appendSystemPrompt`, o título, os agentes e três variáveis de token.
  - Ficam fixos desde o pré-aquecimento: `env` (logo o `CLAUDE_CONFIG_DIR` da conta),
    `mcpServers`, hooks, `canUseTool`, skills, `allowedTools`, plugins e `settingSources`.
  - O app monta servidores MCP e hooks por conversa, e a conta por sessão. Logo, seria
    preciso um processo reserva por conta e uma refatoração grande para tirar os MCP
    por conversa do processo.
  - Ocupa cerca de 590 MB por reserva, permanentemente.
- **Por que não**: é incompatível com a montagem atual da sessão. O custo fixo de RAM
  num PC já entre 77 e 84% pesa mais que o ganho.

## Recomendação

**Opção 3**: pré-aquecer no primeiro caractere digitado, com estas guardas:

1. **Só quando não há sessão viva** para a conversa. `connect()` já retorna cedo se
   estiver conectada (App.tsx:2581).
2. **Não aquecer no modo Automático** (`revalidatesAuto`): o modelo depende do texto. Além
   disso, `connect(conv, auto)` com um `connect(conv)` em andamento recebe a promessa
   em andamento (App.tsx:2582-2583) e perderia o prompt automático. Também não aquecer
   na Central.
3. **Teto de RAM**: não aquecer com o uso do sistema acima de 85%. Pode ser checado no
   processo principal, antes de `new AgentSession` (index.ts:2813).
4. **No máximo 1 sessão aquecida e não enviada por vez**. Uma nova descarta a anterior.
5. **Lease**: com `warm`, liberar o lease logo depois de `s.start()` (index.ts:2900). O
   `agent:send` o retoma (index.ts:3006-3007).
6. **Descarte**: encerrar a sessão aquecida e não enviada quando a pessoa:
   - troca ou sai da conversa;
   - apaga o texto (`hasText` volta a false);
   - fica cerca de 2 min sem enviar.
7. **Conta, modelo e esforço**: passar o mesmo `claudeAccountId` que o envio usaria. Uma
   mudança antes do envio cai na substituição de sessão que já existe.
8. **Medir o ganho**: uma fase `warm` em `SessionTiming` (sessionTiming.ts:18). O
   `startToSend` da linha `turn-timing` mostra quanto da subida ficou escondido.
9. **Aquecimento real (opcional)**: `await this.q.initializationResult()` em segundo
   plano depois do `query()` (agentSession.ts:1670). O processo sobe de qualquer jeito.
   Isso só garante que um erro de subida apareça antes do envio.

Ganho esperado: cerca de 1,5–2,0 s a menos na primeira mensagem de uma conversa sem
sessão viva.

## Consequências

### Positivas
- A primeira resposta de cada conversa chega cerca de 1,7 s mais cedo, na maioria dos casos.
- O caminho reaproveita `connect`/`startAgentSession`, a substituição de sessão e a
  retomada do lease. O código novo fica pequeno.
- Com a fase `warm` no log, o ganho fica medido e não presumido.

### Negativas
- Quem digita e desiste gasta cerca de 590 MB por até 2 min.
- Quem muda modelo, esforço ou conta depois de digitar paga uma subida a mais (a da
  sessão substituta). É o mesmo custo de hoje, só que antecipado.
- Há mais estado no renderer: qual conversa tem sessão aquecida e ainda não enviada.

### Riscos
- **Sessão órfã ocupando RAM**: mitigada pelo descarte (guarda 6), pelo teto de 1
  (guarda 4) e pelo teto de RAM (guarda 3).
- **Lease preso sem turno**: mitigado pela guarda 5. A retomada no envio já existe.
- **Corrida com o modo Automático**: evitada não aquecendo nesse modo (guarda 2).
- **MCP do usuário mais pesados no futuro**: o custo cresce junto. O teto de RAM limita o
  estrago.

## Onde mudaria (se aprovado)

| Arquivo:linha | O que muda |
|---|---|
| src/renderer/src/components/Composer.tsx:274 e useHasTextSignal.ts:28 | Nada. É o sinal do primeiro caractere, que já existe. |
| src/renderer/src/components/ChatPanel.tsx:390, 664 e chatDisplay.ts:50 | `onComposerHasText` passa a disparar o aquecimento (true) e o descarte (false). |
| src/renderer/src/components/ChatFloat.tsx:158 | Chat flutuante: mesmo gancho ao lado do `setComposerHasText`. |
| src/renderer/src/App.tsx:2571-2639 | `connect`: modo `warm` (guarda de Automático e da Central; marca de "aquecida e não enviada"); atenção ao retorno em andamento em 2582-2583. |
| src/renderer/src/App.tsx (troca de conversa e envio, 3010-3017) | Ao trocar de conversa, descartar a sessão aquecida. O envio não muda: reaproveita a sessão e só limpa a marca. |
| src/shared/api.ts:617, src/shared/ipc.ts:2630, src/preload/index.ts:484 | `warm?: boolean` opcional nas opções de `startAgent`/`agent:start`. |
| src/main/index.ts:2597-2946 (`startAgentSession`) | Teto de RAM antes de 2813. Com `warm`, liberar o lease depois de `s.start()` (~2900). Conta resolvida em 2701, como hoje. |
| src/main/index.ts:3006-3007 | Nada. A retomada do lease no envio já existe. |
| src/main/agentSession.ts:1113, 1670 | Opcional: `initializationResult()` em segundo plano. |
| src/main/sessionTiming.ts:18 | Fase `warm` na subida, para medir o ganho. |
| src/shared/novidades.json | Uma linha em `"proxima"` (regra do projeto). |
