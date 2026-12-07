# Tarefas com worktree e GitHub — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "+ Nova tarefa" cria worktree + branch e uma conversa que trabalha nela; a barra lateral agrupa as conversas por tarefa; "Abrir PR" leva o trabalho ao GitHub.

**Architecture:** Campo opcional `tarefa` no payload da conversa (sem migração). Serviço de worktree no main (git), PR/issues no módulo GitHub existente, IPC novo, e um componente de barra lateral encaixado antes da lista atual de conversas. `conv.cwd` continua sendo o projeto; `pastaDeTrabalho(conv)` é onde o agente trabalha.

**Tech Stack:** Electron, TypeScript, React, vitest, git CLI, GitHub REST.

**Spec:** `docs/superpowers/specs/2026-12-07-tarefas-worktree-design.md`

## Global Constraints

- Conversa sem `tarefa` se comporta exatamente como hoje (testes existentes do Sidebar/App sem alteração).
- Branch `tarefa/<slug>`; pasta `<projeto>.tarefas/<slug>`; slug = nome em minúsculas, sem acento, `[a-z0-9-]`, até 40.
- Toda chamada git passa pela trava do projeto (`gitProjectBusy`) e pelo binário de `gitBinary`; rede pela fila de `gitNetwork`.
- GitHub só com o token de `githubAuthStore`; sem token, os botões de PR/issue somem e "Juntar na main" aparece.
- Estado do PR: consulta ao abrir o projeto e a cada 5 min só enquanto houver PR aberto.
- Arquivos < 500 linhas; textos para o usuário em português simples; linha em `"proxima"` de `src/shared/novidades.json`.
- Testes pelo PowerShell (`npx vitest run …`); `npm run typecheck`.

## Review Focus

1. **Pasta da tarefa apagada à mão** (ou em outro PC): abrir a conversa não pode quebrar; ela abre na pasta do projeto com aviso "a pasta da tarefa não existe neste PC". Teste na Task 4.
2. **Nome de tarefa com acento, espaço ou repetido:** slug válido e único (`-2`). Teste na Task 2.
3. **Remover com mudanças não salvas:** recusa e diz o que há; só remove com confirmação. Teste na Task 2.
4. **PR já existente para a branch** (criado fora do app): reusa o número em vez de falhar. Teste na Task 3.
5. **Token do GitHub expirado no meio:** erro em português e nada gravado pela metade. Teste na Task 3.

---

### Task 1: Modelo e `pastaDeTrabalho`

**Files:** Create `src/shared/tarefas.ts` + `src/shared/tarefas.test.ts`. Modify `src/renderer/src/types.ts` (`Conversation.tarefa?: Tarefa`).

**Produces:** `Tarefa` (spec), `slugDaTarefa(nome: string, existentes: readonly string[]): string`, `pastaDeTrabalho(c: { cwd: string; tarefa?: Tarefa }): string`, `estadoDaTarefa(t: Tarefa, ultimoPedidoConcluido: boolean): 'fazendo' | 'em-revisao' | 'concluida'`.

- [ ] Testes: slug ("Tela de Login!" → "tela-de-login"; repetido → "-2"; vazio → "tarefa"); `pastaDeTrabalho` com e sem tarefa; estado (juntado → concluída; PR aberto → em-revisao; último pedido concluído → em-revisao; senão fazendo).
- [ ] Ver falhar, implementar, ver passar, commit `feat(tarefas): modelo da tarefa e pasta de trabalho`.

### Task 2: Serviço de worktree (main)

**Files:** Create `src/main/tarefas/worktrees.ts` + `worktrees.test.ts` (repo git temporário real).

**Consumes:** Task 1. **Produces:**
- `criarWorktree(projeto: string, nome: string, base: string): Promise<Tarefa>`
- `removerWorktree(t: Tarefa, projeto: string, opts: { forcar: boolean }): Promise<{ ok: true } | { ok: false; motivo: 'mudancas'; arquivos: string[] }>`
- `juntarNaMain(t: Tarefa, projeto: string): Promise<{ ok: boolean; mensagem: string }>`
- Erros como `TarefaErro` com `mensagem` em português.

- [ ] Testes: cria pasta e branch; nome repetido vira `-2`; branch já existente → erro claro e nada criado; projeto sem git → erro claro; remover limpo; remover com mudança → `motivo: 'mudancas'`; `forcar` remove; juntar com árvore limpa faz merge; juntar com árvore suja recusa.
- [ ] Implementar com `gitBinary` + trava `gitProjectBusy`; commit `feat(tarefas): criar, remover e juntar worktrees`.

### Task 3: GitHub — PR e issues

**Files:** Create `src/main/github/pulls.ts`, `src/main/github/issues.ts` + testes com `fetch` dublado.

**Produces:**
- `abrirPr(dono: string, repo: string, t: Tarefa, corpo: string, token: string): Promise<NonNullable<Tarefa['pr']>>` (push antes, pela fila de rede; PR existente para a branch é reusado)
- `estadoDoPr(dono, repo, numero, token): Promise<NonNullable<Tarefa['pr']>['estado']>` (merged → juntado; review APPROVED → aprovado; closed → fechado; senão aberto)
- `issuesAbertas(dono, repo, token): Promise<{ numero: number; titulo: string; url: string }[]>`
- `donoERepo(projeto: string): Promise<{ dono: string; repo: string } | null>` a partir do remoto `origin` (reusar `gitRemote.ts`).

- [ ] Testes: cria PR; reusa PR existente (422 "already exists" → busca e devolve); estados; issues sem PRs; token inválido (401) → erro "reconecte o GitHub" sem gravar nada.
- [ ] Implementar; commit `feat(github): abrir PR, estado do PR e issues da tarefa`.

### Task 4: IPC e a pasta do agente

**Files:** Modify `src/shared/ipc.ts` (Channels + tipos), `src/preload/index.ts`, `src/main/tarefas/tarefasIpc.ts` (novo, registrado no index.ts), `src/renderer/src/App.tsx` (`startAgent` com `pastaDeTrabalho(conv)`), e os demais usos de `conv.cwd` como "onde o agente trabalha" (levantar com grep: Composer @, CodeMonitor/árvore, GitSaveDialog, Mapa).

**Produces:** `window.api.tarefasCriar({ projeto, nome, base, issue? }) → Tarefa`, `tarefasRemover`, `tarefasJuntar`, `tarefasAbrirPr`, `tarefasEstadoPr`, `githubIssues({ projeto })`.

- [ ] Testes: handler valida entrada (pasta do projeto conhecida, nome não vazio); `startAgent` recebe a pasta da tarefa; pasta da tarefa inexistente → começa na pasta do projeto com aviso (Review Focus 1); cada uso trocado tem teste.
- [ ] Implementar; commit `feat(tarefas): canais do app e agente na pasta da tarefa`.

### Task 5: Barra lateral — `SidebarTarefas`

**Files:** Create `src/renderer/src/components/SidebarTarefas.tsx` + `.test.tsx` + `sidebarTarefas.css`. Modify `Sidebar.tsx` só em dois pontos: botão ⎇+ na linha do projeto (git local) e `<SidebarTarefas …/>` antes de `shown.map(...)`, com a lista atual filtrada para conversas sem `tarefa`.

- [ ] Testes: agrupa conversas por tarefa; conversas sem tarefa continuam na lista atual; estado e chip do PR; negrito + ponto quando há novidade (mesma regra de `quadroNaoLidos`); menu com Abrir PR (some sem GitHub) / Juntar / Abrir pasta / Remover; suíte do Sidebar existente verde sem alteração.
- [ ] Implementar; mostrar na versão de teste (CDP 9333, sem mouse simulado); commit `feat(tarefas): tarefas na barra lateral`.

### Task 6: Diálogo "Nova tarefa"

**Files:** Create `src/renderer/src/components/NovaTarefaDialog.tsx` + teste. Ligado ao ⎇+ (App abre o diálogo; ao criar, abre a conversa nova com `tarefa`).

- [ ] Testes: nome obrigatório; aba "Da issue" lista issues e preenche nome; base padrão "main"; erro do git aparece no diálogo; sucesso cria conversa com `tarefa` e abre.
- [ ] Implementar (invocar `ux-writing` para os textos); commit `feat(tarefas): diálogo de nova tarefa`.

### Task 7: Estado do PR, novidades e documentação

- [ ] Consulta do estado do PR (ao abrir o projeto; a cada 5 min com PR aberto) com teste de que não consulta sem PR.
- [ ] `"proxima"`: "Você pode criar uma tarefa num projeto: ela ganha uma cópia própria do código, para o agente trabalhar sem atrapalhar as outras conversas, e um botão para abrir o PR no GitHub."
- [ ] Bateria completa + typecheck; atualizar `docs/MEMORIA-E-PENDENCIAS.md`; commit e push.
