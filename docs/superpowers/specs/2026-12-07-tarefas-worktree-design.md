# Tarefas com worktree e GitHub (design)

Data: 07/12/2026. Inspirado no Orca (github.com/stablyai/orca), testado em 07/12. Abordagem A (aprovada): a tarefa é
um campo da conversa, não uma entidade nova.

## Objetivo

Trabalhar em várias coisas no mesmo projeto ao mesmo tempo sem um agente pisar no outro, e levar o trabalho ao
GitHub por PR. Projeto → tarefas (worktree + branch) → conversas.

Sucesso:
1. "+ Nova tarefa" cria worktree e branch e abre uma conversa cujo agente trabalha só na pasta da tarefa.
2. A barra lateral mostra as tarefas do projeto com estado (fazendo / em revisão / concluído), PR e o negrito de
   novidade; as conversas sem tarefa aparecem como hoje.
3. "Abrir PR" faz push e cria o PR; a tarefa mostra número e estado (aberto, aprovado, juntado).
4. Nada da estrutura atual quebra: conversa sem `tarefa` se comporta exatamente como hoje (testes existentes verdes).

## Decisões do usuário (07/12)

- Worktree = um pedido/tarefa, dentro do projeto.
- Criação: botão "+ Nova tarefa" (nome ou issue do GitHub). Criação automática ao escrever o primeiro arquivo fica
  para a ETAPA 2 (exige reiniciar a sessão com outra pasta no meio do turno).
- Fim: "Abrir PR" no GitHub; sem GitHub conectado, "Juntar na main" local.
- Pasta: `<pasta do projeto>.tarefas\<nome>` (ao lado do projeto, mesmo disco).
- Sem o redesenho do Mac (não foi trazido): a parte nova fica em componentes próprios, encaixada nos pontos atuais.

## Encaixe na arquitetura (conferido no código em 07/12)

| Ponto | Hoje | Com tarefas |
|---|---|---|
| Conversa gravada | `conversations_v2.payload_json` (SQLite) / payload no Postgres: a conversa inteira em JSON | campo opcional `tarefa` no payload; sem migração, sem mudança em sync/backup |
| Pasta do agente | `App.tsx` → `window.api.startAgent({ cwd: conv.cwd })` (única chamada) | `cwd: pastaDeTrabalho(conv)` |
| Agrupar por projeto | `conv.cwd` | continua `conv.cwd` (pasta do projeto) |
| Identidade do projeto / quadro | `resolveProjectIdentity(cwd)` por remoto git + 1º commit | worktree do mesmo repo = mesmo projeto e mesmo quadro |
| Git | `src/main/git/*` (`gitBinary`, `gitSave`, `gitNetwork`, fila de rede) | serviço novo `src/main/tarefas/worktrees.ts` usa o mesmo binário e a mesma trava por projeto (`gitProjectBusy`) |
| GitHub | `src/main/github/*` (login, token em `githubAuthStore`, `repos.ts`) | `src/main/github/pulls.ts` e `issues.ts` com o mesmo token |
| IPC | `Channels` em `src/shared/ipc.ts`, preload, handlers no main | canais `tarefasCriar`, `tarefasRemover`, `tarefasAbrirPr`, `tarefasEstadoPr`, `githubIssues` |

Outros usos de `conv.cwd` que significam "onde o agente trabalha" (referências @ do Composer, árvore de arquivos /
tela de código, salvar no git, mapa do projeto) passam a usar `pastaDeTrabalho(conv)`. A lista exata é levantada na
Etapa 1 do plano (grep), e cada troca leva teste.

## Modelo

```ts
// src/shared/tarefas.ts
export interface Tarefa {
  nome: string            // "Tela de login"
  slug: string            // "tela-de-login" (pasta e branch)
  branch: string          // "tarefa/tela-de-login"
  pasta: string           // "C:\\projects\\agent-code.tarefas\\tela-de-login"
  base: string            // "main"
  issue?: { numero: number; titulo: string; url: string }
  pr?: { numero: number; url: string; estado: 'aberto' | 'aprovado' | 'juntado' | 'fechado' }
  criadaEm: number
}
// Conversation (src/renderer/src/types.ts) ganha: tarefa?: Tarefa
export function pastaDeTrabalho(c: { cwd: string; tarefa?: Tarefa }): string // tarefa?.pasta ?? cwd
```

Estado exibido (derivado, não gravado): `concluído` se `pr.estado === 'juntado'`; `em revisão` se há PR aberto ou o
último cartão de pedido da conversa está concluído; senão `fazendo`.

## Ciclo

1. **Criar:** `git worktree add -b tarefa/<slug> <projeto>.tarefas/<slug> <base>` → conversa nova com `tarefa`
   preenchida. Nome repetido ganha sufixo `-2`. Falha do git aparece em português ("a branch já existe", "o projeto
   não é um repositório git") e nada é criado pela metade.
2. **Trabalhar:** o agente roda em `tarefa.pasta`. Quadro e PO como hoje.
3. **Abrir PR:** push da branch (`gitNetwork`, fila de rede) + `POST /repos/{owner}/{repo}/pulls` (título = nome,
   corpo = resumo dos cartões + "Closes #N" se veio de issue). Grava `tarefa.pr`.
4. **Estado do PR:** consulta ao abrir o projeto e a cada 5 min enquanto houver PR aberto (sem polling sem PR).
5. **Juntar na main (sem GitHub):** `git merge --no-ff tarefa/<slug>` na pasta do projeto, só com a árvore limpa.
6. **Remover:** `git worktree remove` (recusa com mudanças não salvas, a menos que o usuário confirme) e apaga a
   branch local se juntada. A conversa fica, sem `tarefa.pasta` ativa (abre na pasta do projeto).

## Tela

- **Barra lateral:** componente novo `SidebarTarefas` renderizado dentro de `project-convs` ANTES da lista atual; a
  lista atual recebe só as conversas sem `tarefa` (um filtro). Linha da tarefa: ícone ⎇, nome (negrito + ponto se
  há novidade, mesmo modelo do sino), estado, chip do PR ("PR #34 ✓"). Clicar expande as conversas da tarefa; botão
  "+" na linha da tarefa abre outra conversa nela; menu (…) com Abrir PR / Juntar na main / Abrir pasta / Remover.
- **Linha do projeto:** um botão novo ⎇+ "Nova tarefa" ao lado do "+" de conversa (só em projeto git local).
- **Diálogo "Nova tarefa":** nome, ou aba "Da issue" (issues abertas do repositório no GitHub), e branch base.
- Textos em português simples; erros dizem o que fazer.

## Fora do escopo (etapa 2)

Criação automática ao escrever; tarefa sem conversa; tela de colunas por tarefa; limpeza automática por regras;
worktrees de outro PC (a `pasta` é local: em outro PC a tarefa aparece como "só no outro PC").

## Testes

- Serviço de worktree com repositório git temporário real: criar, nome repetido, branch existente, remover com e sem
  mudanças, juntar na main.
- GitHub com `fetch` dublado: criar PR, ler estado, listar issues, erro de token.
- `pastaDeTrabalho` e os pontos trocados (startAgent recebe a pasta da tarefa).
- `SidebarTarefas`: agrupa por tarefa, conversas sem tarefa continuam na lista atual, negrito, chip do PR.
- Regressão: suíte do Sidebar e do App sem mudanças de comportamento para conversa sem tarefa.
