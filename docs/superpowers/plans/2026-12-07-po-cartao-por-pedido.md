# PO com um cartão por pedido — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um cartão por pedido do usuário, com a lista de passos do agente como checklist dentro dele. O PO roda só no fim de um turno que escreveu algo, com instruções de menos de 3.000 caracteres.

**Architecture:** O quadro deixa de fazer um cartão por item da lista de passos (`syncBoardItems`) e passa a gravar o snapshot como `checklist` de um cartão de pedido (`upsertBoardPedido`). Quem decide entre continuar o cartão ou abrir um novo é uma função pura de sobreposição de ids. O `Po` perde a fase de abertura e o portão TypeSafe. O fechamento só dispara com escrita no turno e usa um prompt e um digest novos e enxutos. O veredito ganha a linha `PEDIDO`. A tela troca o cartão pelo desenho B (anel de progresso).

**Tech Stack:** Electron + TypeScript, vitest, SQLite (`node:sqlite`), Postgres (`pg`), React.

**Spec:** `docs/superpowers/specs/2026-12-07-po-cartao-por-pedido-design.md`

## Global Constraints

- Instruções do PO (`PO_SYSTEM_PROMPT_PEDIDO` mais os trechos condicionais): **≤ 3.000 caracteres** cada combinação.
- Tetos do digest: mensagem do usuário 4.000; checklist 20 itens × 120; arquivos alterados 30 linhas; fim da resposta 4.000.
- Ferramentas que contam como escrita: `Edit`, `Write`, `MultiEdit`, `NotebookEdit`. Também conta o `git status --porcelain` do projeto mudar durante o turno.
- Título provisório do cartão: primeira linha da mensagem do usuário, até 80 caracteres.
- Ficam: `AUTORIZAR`, `REVOGAR`, `SEGURAR` e `ETAPA` (estes dois só em turno da fila do Planejador), além do vigia do git.
- Saem: rodada de abertura, `boardGate` (TypeSafe), `NOVA`, `FEITA`, `ANDAMENTO`, `TITULO`, `PENDENTE … VOCÊ/BOTÃO/RESPONDER`, padrão de fechamento (`poCloseDefault.ts`), cartões de outras conversas no digest.
- Arquivos com até 500 linhas. Toda mudança adiciona uma linha em português simples em `"proxima"` de `src/shared/novidades.json`.
- Rodar testes pelo PowerShell (no Git Bash o `c:` minúsculo carrega o vitest duas vezes). Typecheck: `npm run typecheck`.
- Sem chave de modo antigo. Cartões antigos ficam como estão.

## Review Focus

1. **Lista de passos reescrita do zero no meio do mesmo pedido** (o agente apaga tudo e recria com ids novos): vira cartão novo. O antigo deve ficar "a fazer" com motivo, não sumir. Teste na Task 3.
2. **Duas listas na mesma conversa, uma concluída e outra nova:** o cartão concluído não pode ser reaberto nem apagado. Teste na Task 3.
3. **Turno interrompido (Stop, cota acabou) depois de escrever:** sem rodada do PO; o cartão fica "a fazer" com "aguardando revisão". Teste na Task 4.
4. **Resposta do PO com `PEDIDO` para um id que não existe ou de outra conversa:** é ignorada sem lançar erro. Teste na Task 6.
5. **Checklist com texto longo ou com 50 itens:** o digest corta (20 × 120) e a tela não estoura o cartão (mostra "+ N"). Testes nas Tasks 5 e 8.

---

### Task 1: Colunas `checklist` e `usou` no cartão

**Files:**
- Modify: `src/shared/ipc.ts` (tipo `BoardItem`, ~linha 265; tipos novos ao lado)
- Modify: `src/main/board/boardModel.ts` (`BOARD_COLUMNS`, `boardSelectColumns`, `BoardItemRow`, `boardItemFromRow`)
- Modify: `src/main/persistence/sqliteSchema.ts` (migração 22, padrão da 20 nas linhas 606-612 e 679)
- Modify: `src/main/persistence/postgresBoardParent.ts` (`ensurePostgresBoardPedido`, padrão de `ensurePostgresBoardReplyKind`, linha 70) e `postgresRepository.ts:523-527`
- Modify: `src/main/persistence/cloudSync/syncTables.ts` e o inventário do backup que lista `board_items`
- Test: `src/main/persistence/sqliteBoardPedido.test.ts` (novo), `src/main/board/boardModel.test.ts`

**Interfaces:**
- Produces:
  - `export interface BoardChecklistItem { id: string; texto: string; status: BoardItemStatus }`
  - `export interface BoardUso { memorias: string[]; skills: string[] }`
  - `BoardItem.checklist?: BoardChecklistItem[] | null`
  - `BoardItem.usou?: BoardUso | null`
  - Colunas `checklist TEXT` e `usou TEXT` (JSON) em `board_items`.

- [ ] **Step 1: Testes que falham.** Em `sqliteBoardPedido.test.ts`, `'migração 22 cria checklist e usou, e o cartão antigo lê null'`: abrir um SQLite temporário com as migrações, inserir um cartão sem as colunas novas e conferir `checklist === null` e `usou === null`. Em `boardModel.test.ts`, `'boardItemFromRow lê checklist e usou do JSON e ignora JSON inválido'`: com `checklist: '[{"id":"1","texto":"a","status":"completed"}]'` o resultado é o array; com `'{x'` o resultado é `null`.
- [ ] **Step 2:** `npx vitest run src/main/persistence/sqliteBoardPedido.test.ts src/main/board/boardModel.test.ts` deve falhar.
- [ ] **Step 3: Implementar.**
  - Migração SQLite: `migration(22, 'sqlite-v2-board-pedido', SQLITE_BOARD_PEDIDO_SCHEMA, '')` com dois `ALTER TABLE board_items ADD COLUMN`.
  - Postgres: duas chamadas a `ensureBoardColumn`. O `boardSelectColumns` ganha o parâmetro `pedido = true`, seguindo o padrão dos flags que já existem.
  - Incluir as colunas em `syncTables.ts` e no inventário do backup.
- [ ] **Step 4:** os testes do Step 2 passam. Rodar também `src/main/persistence/cloudSync` e `src/main/backup`.
- [ ] **Step 5: Commit** `feat(quadro): colunas checklist e usou no cartão`.

### Task 2: `upsertBoardPedido` no repositório

**Files:**
- Modify: `src/main/persistence/types.ts` (interface do repositório, ao lado de `syncBoardItems`)
- Modify: `src/main/persistence/sqliteRepository.ts` (perto da linha 1082) e `postgresRepository.ts` (perto da 1123)
- Test: `src/main/persistence/sqliteBoardPedido.test.ts`, mais um caso no teste `live` de Postgres do quadro

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `upsertBoardPedido(input: BoardPedidoInput): Promise<BoardItem>`
  - `interface BoardPedidoInput { projectId: string; projectCwd: string; conversationId: string; cardId: string | null; titulo: string; checklist: BoardChecklistItem[] }`
  - Com `cardId: null`, cria um cartão de origem `agent` com `sourceId = 'pedido:' + randomUUID()`, `sourceTitle = titulo`, `sourceStatus` derivado do checklist (todos `completed` → `completed`; senão `in_progress`) e evento `created`.
  - Com `cardId` preenchido, atualiza `checklist` e `sourceStatus`, sobe `revision` e grava o evento `status_changed` quando o status muda.
  - `addBoardUso(cardId: string, uso: BoardUso): Promise<void>` faz a união sem repetição com o `usou` atual.

- [ ] **Step 1: Testes.**
  - `'cria cartão de pedido com checklist e status em andamento'`.
  - `'atualiza o mesmo cartão: checklist trocado, revision+1, concluído quando todos os itens concluídos'`.
  - `'addBoardUso une sem repetir'`: o cartão já tem `{memorias:['a'],skills:[]}`, chega `{memorias:['a','b'],skills:['x']}` e o resultado é `{memorias:['a','b'],skills:['x']}`.
- [ ] **Step 2:** os testes falham.
- [ ] **Step 3:** implementar nos dois repositórios, com o mesmo SQL de inserção e evento que `createBoardPoItem` já usa.
- [ ] **Step 4:** os testes passam. Com Postgres disponível, rodar o `live` com `AGENT_CODE_PG_INTEGRATION=1`.
- [ ] **Step 5: Commit** `feat(quadro): gravar o cartão do pedido com checklist`.

### Task 3: Agrupar a lista de passos num cartão de pedido

**Files:**
- Create: `src/main/board/pedido.ts` (funções puras, < 120 linhas)
- Modify: `src/main/board/boardService.ts` (`sync`, linhas 197-210; guardar a mensagem do turno em `resumeTurn`, linha 353, que já recebe `text`)
- Test: `src/main/board/pedido.test.ts`, `src/main/board/boardService.test.ts`

**Interfaces:**
- Consumes: Task 2 (`upsertBoardPedido`).
- Produces:
  - `export function checklistDe(items: TaskItem[]): BoardChecklistItem[]` mapeia `content → texto`.
  - `export function cartaoQueContinua(abertos: BoardItem[], items: TaskItem[]): BoardItem | null` devolve o cartão de pedido mais recente, não concluído e não dispensado, da conversa que tenha pelo menos um id de checklist em comum com `items`. Sem nenhum, devolve `null` e o chamador cria um cartão novo.
  - `export function tituloProvisorio(texto: string): string`: primeira linha sem espaços nas pontas, cortada em 80 caracteres com "…".
  - `BoardService.pedidoAberto(convId: string): string | null` é o id do cartão de pedido do turno atual, usado pelas Tasks 4, 6 e 7.

- [ ] **Step 1: Testes em `pedido.test.ts`.**
  - `'lista continuada → mesmo cartão'` (um id em comum).
  - `'lista nova sem ids em comum → null'`.
  - `'cartão concluído nunca é continuado'`.
  - `'tituloProvisorio corta em 80 com reticências e usa só a primeira linha'`.
- [ ] **Step 2: Teste em `boardService.test.ts`:** `'dois snapshots da mesma lista viram um cartão só, com o checklist do último'`, `'lista nova abre outro cartão e o anterior não concluído fica pendente com o motivo "o agente começou outro pedido"'` (Review Focus 1) e `'cartão concluído de outra lista continua concluído'` (Review Focus 2).
- [ ] **Step 3:** os testes falham.
- [ ] **Step 4: Implementar.**
  - `sync` passa a ler os cartões abertos da conversa.
  - Com `cartaoQueContinua`, decide entre continuar e criar.
  - Chama `upsertBoardPedido` com o título vindo da mensagem guardada em `resumeTurn`.
  - O anterior não concluído recebe `applyPo` com `poStatus: 'pending'` e o motivo acima.
  - `syncBoardItems` deixa de ser chamado por este caminho. A função continua no repositório para os testes antigos, e o caminho só é apagado se nenhum outro chamador sobrar (conferir com `grep`).
- [ ] **Step 5:** os testes passam. Rodar `src/main/board`.
- [ ] **Step 6: Commit** `feat(quadro): a lista de passos vira o checklist de um cartão por pedido`.

### Task 4: PO só no fim de um turno com escrita

**Files:**
- Modify: `src/main/po/po.ts` (`noteUserMessage` 93-112, `observe` 114-159, `run` 282+)
- Modify: `src/main/index.ts:733-736` (`noteUserTurn` continua chamando `noteUserMessage`, que passa a só preparar o estado)
- Create: `src/main/po/poEscrita.ts` (`turnoEscreveu`, < 60 linhas)
- Test: `src/main/po/poEscrita.test.ts`, `src/main/po/po.test.ts`

**Interfaces:**
- Produces:
  - `export const FERRAMENTAS_DE_ESCRITA = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'] as const`
  - `export function turnoEscreveu(ferramentas: readonly string[], gitAntes: string | null, gitDepois: string | null): boolean`
  - Para o git, `poGit.ts` ganha `gitStatusPorcelain(cwd: string): Promise<string | null>`, que devolve `null` sem repositório ou quando o comando falha.

- [ ] **Step 1: Testes.**
  - `poEscrita.test.ts`: `'Edit conta'`; `'só Read e Grep não contam'`; `'git mudou conta mesmo sem ferramenta de escrita'`; `'git null dos dois lados e sem escrita → false'`.
  - `po.test.ts`:
    - `'mensagem do usuário não chama o modelo'`: o mock de `consultWithFailover` fica com 0 chamadas depois de `noteUserMessage`.
    - `'turno só de leitura não chama o PO'`.
    - `'turno com Edit chama o PO uma vez'`.
    - `'turno interrompido depois de escrever não chama e o cartão fica pendente com "aguardando revisão"'` (Review Focus 3).
    - `'boardGate não é consultado'`.
- [ ] **Step 2:** os testes falham.
- [ ] **Step 3: Implementar.**
  - `noteUserMessage` guarda o texto, o `cwd` e o `gitStatusPorcelain` inicial, sem chamar `start`.
  - O fechamento só chama `start(convId, 'close', …)` quando `turnoEscreveu(...)` for verdadeiro.
  - Remover a fase `open` da fila e do cooldown e remover a chamada a `askBoardGate`.
  - Apagar o que ficar sem uso, conferindo com `grep` e o typecheck. A fase `open` sai do tipo `PoPhase`.
- [ ] **Step 4:** os testes passam. Rodar `src/main/po` inteiro, ajustando ou apagando os testes que cobriam a abertura e o portão.
- [ ] **Step 5: Commit** `feat(po): só roda no fim de turno que escreveu; sem abertura nem portão`.

### Task 5: Instrução e digest novos

**Files:**
- Modify: `src/main/po/poPromptText.ts`: novo `PO_SYSTEM_PROMPT_PEDIDO`; os trechos condicionais `PO_TRECHO_AUTORIZACAO` e `PO_TRECHO_FILA` saem de `PO_ETAPA_RULES` e de poHold/poAuthorization, enxugados. Remover `PO_SYSTEM_PROMPT_OPEN`, `PO_SYSTEM_PROMPT_CLOSE` e `PO_ORPHAN_RULES` quando ficarem sem uso.
- Modify: `src/main/po/poPrompt.ts` (`buildPoDigest`, 265-370) e `src/main/po/poRequest.ts:68-75`
- Test: `src/main/po/poPromptPedido.test.ts` (novo), ajustes em `poDigest.test.ts` e `poPrompt.test.ts`

**Interfaces:**
- Consumes: `BoardService.pedidoAberto` e o checklist do cartão (Task 3).
- Produces:
  - `export function buildPoPedidoDigest(input: { userText: string; cartao: { id: string; titulo: string; checklist: BoardChecklistItem[] } | null; arquivos: string[]; reply: string | null }): string`
  - Seções com os tetos de Global Constraints. Cartão ausente: "Sem cartão: crie com PEDIDO NOVO".
  - `export function poPedidoRules(opts: { fila: boolean; autorizacao: boolean }): string`

- [ ] **Step 1: Testes em `poPromptPedido.test.ts`.**
  - `'nenhuma combinação de regras passa de 3000 caracteres'`: as 4 combinações de `{fila, autorizacao}`, com `expect(len).toBeLessThanOrEqual(3000)`.
  - `'digest corta checklist em 20 itens de 120 e mensagem em 4000'` (Review Focus 5).
  - `'digest sem cartão pede PEDIDO NOVO'`.
  - `'trecho da fila só entra com fila: true'`.
- [ ] **Step 2:** os testes falham.
- [ ] **Step 3: Implementar.** O texto de `PO_SYSTEM_PROMPT_PEDIDO` descreve:
  - o formato `PEDIDO <id> | <título> | <resumo> | CONCLUIDO` ou `FALTA: <o que falta>`, e `PEDIDO NOVO | …` quando não há cartão;
  - a regra de título e resumo em português simples (de `PO_TITLE_SUMMARY_RULE`);
  - "na dúvida entre concluído e falta, se o checklist está todo marcado e a resposta não pede nada ao usuário, CONCLUIDO".
- [ ] **Step 4:** os testes passam. Rodar `src/main/po`.
- [ ] **Step 5: Commit** `feat(po): instrução de menos de 3 mil caracteres e digest do pedido`.

### Task 6: Veredito `PEDIDO` e aplicação

**Files:**
- Modify: `src/main/po/poVerdict.ts` (tipos 21-56, parser 142-290) e `src/main/po/poApply.ts`
- Delete: `src/main/po/poCloseDefault.ts` e o teste dele, se ficarem sem uso
- Test: `src/main/po/poVerdictPedido.test.ts` (novo), `po.test.ts`

**Interfaces:**
- Consumes: Tasks 3 e 5.
- Produces:
  - Novo op `{ op: 'pedido'; id: string | null; titulo: string; resumo: string; concluido: boolean; falta: string | null }`. `id: null` vem de `PEDIDO NOVO`.
  - O parser deixa de aceitar `NOVA`, `FEITA`, `ANDAMENTO`, `TITULO` e `PENDENTE`: essas linhas são ignoradas. Continuam `AUTORIZAR`, `REVOGAR`, `SEGURAR` e `ETAPA`.
  - Aplicação: com `id` da conversa, `applyPo({ poTitle: titulo, poNote: resumo, poStatus: concluido ? 'completed' : 'pending', poReason: falta })`. Com `id: null`, `createPoItem` com o mesmo conteúdo. Com `id` que não é da conversa, ignora (Review Focus 4).

- [ ] **Step 1: Testes.**
  - `'PEDIDO … CONCLUIDO'`; `'PEDIDO … FALTA: x'`; `'PEDIDO NOVO cria o cartão'`; `'NOVA e TITULO antigos são ignorados'`.
  - `'id de outra conversa é ignorado sem lançar'`.
  - `'sem veredito o cartão fica pendente com "aguardando revisão"'`.
  - `'AUTORIZAR continua funcionando'`.
- [ ] **Step 2:** os testes falham.
- [ ] **Step 3:** implementar e remover o padrão de fechamento.
- [ ] **Step 4:** os testes passam. Rodar `src/main/po` e `src/main/board`.
- [ ] **Step 5: Commit** `feat(po): veredito PEDIDO conclui ou diz o que falta`.

### Task 7: "Usou" e o vigia do git

**Files:**
- Modify: `src/main/agentSession.ts`: no `result` do turno, junta as memórias lidas (`notarLeituraDeMemoria`) e as skills usadas (`skillado.notarFerramenta` ou o Skill tool) do turno e chama `board.notarUso(convId, uso)`.
- Modify: `src/main/board/boardService.ts`: `notarUso(convId: string, uso: BoardUso): Promise<void>`, que chama `addBoardUso` no `pedidoAberto` e não faz nada sem cartão.
- Modify: `src/main/po/poCommitRound.ts`: o texto da rodada fala em "pedidos" e não em "pendências". O resto fica igual.
- Test: `boardService.test.ts`, `poCommitRound.test.ts`

- [ ] **Step 1: Testes.**
  - `'notarUso grava no cartão aberto e une sem repetir'`.
  - `'notarUso sem cartão não lança'`.
  - `'commit conclui cartão de pedido "a fazer"'`.
- [ ] **Step 2:** os testes falham.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** os testes passam. Rodar `src/main/agentSession` e `src/main/po`.
- [ ] **Step 5: Commit** `feat(quadro): o cartão guarda as memórias e skills usadas`.

### Task 8: Tela, opção B

Antes de codar, invocar as skills `frontend-design` e `react-patterns`. No fim, revisar com `web-design-guidelines`. O desenho de referência está em `.superpowers/brainstorm/430-1796650251/content/cartao-pedido.html`, opção B.

**Files:**
- Modify: `src/renderer/src/components/BoardPanel.tsx` (`Card`, 460-560; `boardProgress`, 1090) e o CSS do quadro
- Create: `src/renderer/src/components/PedidoProgresso.tsx` (anel + checklist resumido, < 150 linhas)
- Modify: `src/renderer/src/components/BoardCardDetail.tsx` (checklist completo, linha "Usou")
- Test: `PedidoProgresso.test.tsx` (novo), `BoardPanel.test.tsx`

**Interfaces:**
- Consumes: `BoardItem.checklist` e `BoardItem.usou` (Task 1).
- Produces: `PedidoProgresso({ checklist, status }: { checklist: BoardChecklistItem[]; status: BoardItemStatus })`.

- [ ] **Step 1: Testes.**
  - `'anel mostra 3/5 e tem rótulo acessível "3 de 5 passos"'`.
  - `'mostra "Agora: <passo em andamento>"'`.
  - `'esconde os concluídos e mostra "+ N concluídos"'`.
  - `'mais de 3 pendentes mostra "+ N" e não lista todos'` (Review Focus 5).
  - `'concluído mostra ✓ e "N passos · concluído"'`.
  - `'a fazer mostra "Falta: <poReason>"'`.
  - `'detalhe mostra "Usou: 2 memórias · frontend-design"'`.
  - `'cartão antigo sem checklist renderiza como hoje'`.
- [ ] **Step 2:** os testes falham.
- [ ] **Step 3: Implementar.**
  - Cores pelos tokens do tema: laranja em andamento, verde concluído, amarelo a fazer.
  - Borda esquerda de 3 px na cor do status.
  - Anel com `conic-gradient` e `role="img"`.
  - `boardProgress` conta cartões de pedido.
- [ ] **Step 4:** os testes passam. Rodar `src/renderer/src/components`.
- [ ] **Step 5:** mostrar na versão de teste (`AGENT_CODE_DEV_DATA_DIR`, CDP 9333) antes de publicar, sem mouse simulado.
- [ ] **Step 6: Commit** `feat(quadro): cartão do pedido com anel de progresso`.

### Task 9: Medição, novidades e documentação

**Files:**
- Modify: `src/shared/novidades.json` (`"proxima"`)
- Modify: `docs/REDUCAO-CONSUMO-INJECOES.md` (registro) e `docs/MEMORIA-E-PENDENCIAS.md`
- Script: `scripts/replay` (a conversa de 6 mensagens da medição de 07/12)

- [ ] **Step 1:** `npm run typecheck` e `npx vitest run` pelo PowerShell. As únicas falhas aceitas são as 3 de atalho de arquivo (EPERM) e as de lentidão que passam quando rodadas sozinhas.
- [ ] **Step 2:** `npx electron-vite build` e rodar a conversa de 6 mensagens. Contar as sessões `Você é o PO` em `~/.claude/projects/<projeto>/` (meta ≤ 3; antes eram 8) e medir o tamanho das instruções.
- [ ] **Step 3:** linhas em `"proxima"`:
  - "O quadro mostra um cartão por pedido seu, com os passos dentro como lista de checagem e um anel de progresso."
  - "O organizador do quadro é chamado bem menos vezes e com instruções menores, o que gasta menos da sua cota."
  - "No detalhe do cartão aparecem as memórias e skills que o agente usou naquele pedido."
- [ ] **Step 4:** registrar no documento os números medidos (chamadas e caracteres, antes e depois).
- [ ] **Step 5: Commit** `docs: medição do PO por pedido e novidades`.
