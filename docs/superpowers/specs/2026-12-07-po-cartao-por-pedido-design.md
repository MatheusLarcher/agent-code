# PO: um cartão por pedido, com checklist (design)

Data: 07/12/2026. Branch: `reducao-consumo-injecoes`. Continua `docs/REDUCAO-CONSUMO-INJECOES.md`
(lá, a medição de 07/12 mostrou 8 rodadas do PO para 6 mensagens).

## Objetivo

Gastar menos com o PO sem perder a organização do quadro.
- Menos chamadas: de 2 por mensagem (abertura + fechamento) para **0 ou 1**.
- Instruções menores: de ~19 mil caracteres (abertura ~3,8 mil + fechamento ~15,4 mil) para **menos de 3 mil**.
- Quadro mais legível: um cartão por pedido do usuário, com os passos como checklist dentro.

Critério de sucesso: na conversa de medição de 6 mensagens (`scripts/replay`), o PO faz **no máximo 3 chamadas**
(hoje 8), e nenhuma instrução do PO passa de 3.000 caracteres (teste automático).

## Decisões do usuário (07/12)

1. Cartão = **um pedido do usuário**. Pergunta ou conversa sem trabalho não cria cartão.
2. O PO só é chamado **no fim de um turno que mexeu em arquivos**.
3. Ficam: concluir por commit (vigia do git), autorizar/revogar commit e push, segurar a fila do Planejador.
4. Sai: "Você precisa..." com botão/resposta (`PENDENTE ... | VOCÊ: ... | BOTÃO | RESPONDER`).
5. O cartão guarda as memórias e skills **usadas** (não as sugeridas), vindas do código.
6. Visual: opção B (anel de progresso, borda colorida pelo status, "Agora: <passo>", concluídos escondidos).

## 1. Fluxo

| Momento | Hoje | Novo |
|---|---|---|
| Usuário envia | Rodada de abertura do PO | Nada no modelo. Código abre ou retoma o cartão do pedido. |
| Agente monta/atualiza a lista de passos (TodoWrite/TaskCreate) | Um cartão por passo (`BoardService`) | A lista vira o `checklist` do cartão do pedido. |
| Turno termina sem escrita | Rodada de fechamento | Nada. |
| Turno termina com escrita | Rodada de fechamento (~15,4 mil de regras) | 1 rodada curta: título, resumo, concluído ou "falta X". |
| Commit fora do chat | `PoCommitRound` conclui pendências | Igual, sobre cartões de pedido. |

### Agrupamento (código, sem modelo)
- O cartão do pedido nasce no primeiro snapshot de lista de passos de um turno. Título provisório: primeira linha
  da mensagem do usuário (até 80 caracteres).
- **Lista nova** (nenhum id de item em comum com a lista do cartão aberto da conversa) → cartão novo; o cartão
  anterior, se não concluído, fica "a fazer".
- **Lista continuada** (algum id em comum) → mesmo cartão; o checklist é substituído pelo snapshot.
- Turno com escrita e sem lista de passos: cria/retoma o cartão do pedido com checklist vazio.
- Status do cartão: `in_progress` enquanto o turno roda; ao fim, o veredito do PO decide `completed` ou
  `pending` ("a fazer" com o motivo). Sem veredito (falha, sem conta): fica `pending` com "aguardando revisão".

### Quando chamar o PO
"Turno com escrita" = o turno chamou ferramenta de escrita (`Edit`, `Write`, `MultiEdit`, `NotebookEdit`) **ou**
o `git status` do projeto mudou durante o turno. Sem isso, nenhuma rodada. Cooldown e fila continuam (60 s),
agora só na fase de fechamento. A rodada de abertura e o portão TypeSafe (`boardGate`) saem.

## 2. O PO novo

### Instrução (< 3.000 caracteres)
Fica:
- título curto e resumo de uma frase em português simples (regra `PO_TITLE_SUMMARY_RULE`, enxugada);
- concluído ou o que falta;
- `AUTORIZAR` / `REVOGAR` (trecho curto);
- `SEGURAR` e `ETAPA` **só quando o turno veio da fila do Planejador** (trecho condicional).

Sai: `NOVA`, `FEITA`, `ANDAMENTO`, `TITULO` por cartão, regras de passos órfãos, cartões devolvidos e o padrão de
fechamento (`poCloseDefault.ts`), `PENDENTE` com `VOCÊ/BOTÃO/RESPONDER`, cartões de outras conversas no digest.

### Resposta (uma linha por cartão; normalmente uma)
```
PEDIDO <id> | <título> | <resumo> | CONCLUIDO
PEDIDO <id> | <título> | <resumo> | FALTA: <o que falta>
```
Mais, quando houver: `AUTORIZAR ...`, `REVOGAR`, `SEGURAR | motivo`, `ETAPA [id] | ...` (formatos atuais).
Linha inválida é ignorada (comportamento atual de `poVerdict.ts`).

### O que o PO lê (digest)
- a mensagem do usuário (teto 4.000);
- o checklist do cartão com status (teto 20 itens × 120);
- os arquivos alterados no turno (até 30 linhas, de `poGit.ts`);
- o fim da resposta final do agente (teto 4.000).
Sai: as 60 ações de ferramenta, as mensagens intermediárias, as tarefas do registro, os cartões de outras conversas.

## 3. Dados

`board_items` ganha duas colunas JSON (texto):
- `checklist`: `[{ id, texto, status: 'pending'|'in_progress'|'completed' }]`;
- `usou`: `{ memorias: string[], skills: string[] }`, preenchido no fim do turno a partir do registro de decisões
  (`rotulo.memoria-lida`, `rotulo.skill-usada`, skill carregada pelo Skillado) do mesmo `turnoId`, acumulado no
  cartão.

Migrações: SQLite numerada (próxima: 22, padrão da 20 em `sqliteSchema.ts`); Postgres via `ensureBoardColumn`
(`postgresBoardParent.ts`); acrescentar as colunas em `cloudSync/syncTables.ts` e no inventário do backup.
`board_item_events` ganha o tipo `checklist_changed` só se a tela precisar; senão, não.

Cartões antigos (um por passo) ficam como estão; o vigia do git continua concluindo os "a fazer". Os cartões de
origem `agent` deixam de ser criados por passo.

## 4. Tela (opção B)

- Cartão: anel com `feitos/total` (cor do status: laranja em andamento, verde concluído, amarelo a fazer), borda
  esquerda na mesma cor, título, hora, linha "Agora: <passo em andamento>", os próximos passos e
  "+ N concluídos". Concluído: anel verde com ✓ e "N passos · concluído". A fazer: "Falta: <motivo>".
- Detalhe (`BoardCardDetail.tsx`): checklist completo, resumo do PO, linha "Usou: N memórias · skills (…)"
  que abre a lista, histórico.
- `boardProgress` passa a contar pedidos, não passos.
- Revisão final com `web-design-guidelines` (contraste, foco de teclado, leitor de tela no anel).

## 5. Testes

- Agrupamento: lista nova → cartão novo; lista continuada → mesmo cartão; turno sem lista e com escrita.
- Checklist: snapshot substitui itens e status; anel e "Agora" na tela (`BoardPanel.test.tsx`).
- Gatilho: turno só de leitura não chama o PO; com `Edit` chama; com `git status` mudado chama.
- Veredito: `PEDIDO ... CONCLUIDO` e `FALTA:`; linhas antigas (`NOVA` etc.) são ignoradas.
- Instrução: teste que falha se qualquer instrução do PO passar de 3.000 caracteres.
- `usou`: preenchido a partir do registro de decisões do `turnoId`.
- Migração SQLite 22 e coluna no Postgres (teste `live` existente).
- Medição: a conversa de 6 mensagens (`scripts/replay`, roteiro consertado em 07/12) antes e depois.

## Fora do escopo

- Reaproveitar memórias/skills do cartão ao retomar um pedido (ideia futura).
- A revisão de cartões parados (`esperaRevisao.ts`, Haiku) e o chat com o PO (`poChat`): ficam como estão.
- Chave para ligar o modo antigo: não haverá; a volta é pela versão anterior.
