# Spec — Orquestração de memórias: árvore, grafo, decisão e busca (P8)

Data: 26/11/2026 · Status: **revisada em 26/11 (D41–D46)** · Fonte das decisões: `docs/orquestracao/REGISTRO.md`
(D6, D8–D14, D23–D40), `GRAFO-BUSCA.md`, `REGRAS-MEMORIA.md`, `BANCO.md`.

## 1. Objetivo

Trocar a escolha de memórias de hoje (Sonnet lê os cabeçalhos de todas as memórias a cada mensagem:
~60 mil tokens, 4,9 s, nota 93% — linha de base D24) por uma **busca sem IA no caminho da mensagem**
(D6), apoiada numa **árvore de temas e níveis** e num **grafo**, organizada fora da conversa pelo
**memorista** e pelo **bibliotecário**. IA na escolha só como reforço, em degraus, quando a busca
estiver insegura (D36).

**Metas (medidas no ambiente controlado, 20 pedidos × 3 repetições, juiz Sonnet):**
- **sem IA:** nota **≥ 75%** como alvo inicial (melhor até agora: 63%), tempo **< 200 ms**, estabilidade
  (mesma escolha nas 3 repetições) **100%**, ~0 tokens (D41);
- **com os degraus de IA** (só quando a busca fica insegura): nota **≥ 90%** (hoje 93%), sem extras que
  atrapalham, gastando em média **≤ 15 mil tokens** de entrada por mensagem para escolher (hoje ~60 mil) (D41).

## 2. Fora do escopo

Aprender com o uso (peça 8: LightGBM/LambdaRank, Python), pré-carregamento (peça 6), cofre/nuvem
(D18–D21), visualizador como tela do app (D39: primeiro página separada), mudar o app principal
congelado (0.1.185). Tudo é feito e medido no **app de teste**.

## 3. Estrutura (D30, D32, D35, D37, D38)

```
TEMA (genérico: apura, plataforma, opti, …, geral)
├── fast · curto · medio · longo     (memórias por data de modificação)
└── observacoes                      (particularidades; não envelhecem)
```

- **Memória:** ID interno fixo; tema; nível; título; gancho; contexto (conversa + projeto + o que
  se fazia — D34); criação; modificação; último uso; vezes usada; **importância 1–5** (D38); versão;
  situação (ativa/aposentada); `sempre`.
- **Tema:** nome, 1 linha, palavras características, perfil de sentido (média dos vetores).
- **Ligação entre temas:** A, B, força 0–1, motivo (parecidas / usados juntos / usuário), quem, quando.
- **Ligação entre memórias:** `relacionada`, `contradiz`, `substitui` (memorista); `parecida`,
  `usadas_juntas` (bibliotecário), com peso e datas.
- **Versões:** toda alteração vira versão nova com data e autor (D25).
- **Os arquivos `.md` seguem sendo a memória (D43).** O memorista grava no **cabeçalho** de cada uma a
  data de criação, a de modificação e o tema; o banco guarda uma cópia desses campos e o que é novo
  (nível, versões, ligações, uso) para a busca. Arquivos por nível são uma **visão gerada**, sem
  substituir os atuais. Índice de busca e grafo vivem na memória do app e são refeitos a cada passada do
  bibliotecário.
- **Datas (D42):** valem as do banco (criação, modificação, último uso); a data escrita no texto só entra
  como reserva quando o banco não tem (acervo de teste).

## 4. Banco (migration nova em `postgresMigrations.ts`; local e nuvem; nunca à mão)

Parte já proposta em `BANCO.md` §"Campos novos", ajustada às decisões:

| Tabela | Campos |
|---|---|
| `memory_entries` (+) | `topic_id`, `nivel` (`fast`/`curto`/`medio`/`longo`/`observacao`), `nivel_em`, `nivel_motivo`, `importancia` (1–5), `last_used_at`, `use_count`, `contexto_projeto`, `contexto_fazendo` |
| `memory_versions` (nova) | `memory_id`, `revision`, `body`, `title`, `hook`, `autor` (`memorista`/`bibliotecario`/`usuario`), `motivo`, `created_at` |
| `memory_topics` (nova) | `id`, `nome`, `descricao`, `palavras` (jsonb), `perfil` (vetor serializado), `atualizado_em` |
| `memory_topic_links` (nova) | `tema_a`, `tema_b`, `forca`, `motivo`, `autor`, `atualizado_em` |
| `memory_links` (nova) | `origem_id`, `destino_id`, `tipo`, `peso`, `autor`, `criado_em`, `atualizado_em` |
| `memory_usage` (nova) | `memory_id`, `conv_id`, `turn_id`, `at`, `como` (`sempre`/`direto`/`busca`/`grafo`/`ia`/`ferramenta`), `nivel`, `pontuacao` |
| `bibliotecario_rodadas` (nova) | `id`, `inicio`, `fim`, `acao`, `memorias` (jsonb), `resultado` |

Backfill de `memory_usage`, `use_count` e `last_used_at` a partir de `context_turn.memories_json`.
Gravação de memória continua **só** por `memory_propose`/serviço de memória (REGISTRO §5).

## 5. Componentes

| Módulo (novo, `src/main/memoria/orquestracao/`) | Faz | Bibliotecas |
|---|---|---|
| `catalogo.ts` | Monta o índice do catálogo (fichas de memória e tema) e busca por palavras | MiniSearch |
| `sentido.ts` | Vetores locais com cache (reaproveita `memoryRanker.ts`) | transformers.js |
| `grafo.ts` | Grafo de temas e grafo de memórias; PageRank personalizado | graphology, graphology-metrics |
| `busca.ts` | Caminho da mensagem, etapas 0–5 (§6) | os três acima |
| `degraus.ts` | Etapa 6: IA em degraus pelo caminho do app (sem chave de API) | — |
| `ferramentaBuscar.ts` | Ferramenta `buscar_memoria(texto \| tema \| nivel)` do agente (D10) | `busca.ts` |
| `bibliotecario.ts` | Passada de hora em hora (§7) | LangChain.js, Louvain, graphology |
| `niveis.ts` | Regra de níveis (REGRAS §4) — fase 1 | — |

Memorista (`src/main/memoria/memorista.ts`) passa a: receber as ~10 parecidas pela busca local em
vez das 40 primeiras do índice (D26); gravar no cabeçalho da memória **data de criação, data de
modificação e tema** (D43), além de importância, contexto e ligações (REGRAS §2–3).

**Modelo de sentido (D44):** antes de ligar, medir RAM e tempo da 1ª carga do transformers.js no Mac
(8 GB); se pesar, ele só carrega quando a 1ª busca precisar.

## 6. Caminho da mensagem (D36)

0. **Tema:** MiniSearch + sentido contra as fichas de tema; mantém o tema da conversa, troca só com
   folga clara (D32).
1. **Direto:** `sempre` + observações + fast do tema.
2. **Busca no tema:** catálogo filtrado pelo tema; palavras + sentido por RRF; peso por nível
   (curto > médio > longo), recência (decaimento pela data de modificação) e importância.
3. **Espalhar:** PageRank personalizado a partir das melhores, no grafo de memórias.
4. **Temas ligados:** geral e correlacionados fortes (D33), com peso menor.
5. **Decisão:** até 8; corte relativo à melhor nota; `contradiz` em par; `substitui` só a vigente;
   lista curta dos temas sempre vai; o resto pela ferramenta.
6. **Confiança baixa → IA em degraus:** Haiku (observações + fast) → Sonnet (curto + médio) → Opus
   (médio + longo), parando no primeiro que resolver.

Cada mensagem grava em `memory_usage` como cada memória entrou (base da peça 8).

## 7. Bibliotecário (D11, D26, D28, D31)

De hora em hora, fora da conversa: confere o que o memorista gravou; junta repetidas (versão nova +
`substitui`); calcula `parecida` (LangChain.js + sentido local) e `usadas_juntas` (de `memory_usage`,
com decaimento); atualiza força entre temas e sugere temas (Louvain); recalcula níveis (fase 1 por
regra; fase 2 ele mesmo decide, regra confere); ajusta importância pelo uso; resume o longo prazo
(D12); regenera arquivos de nível; registra a passada em `bibliotecario_rodadas`. Nunca apaga.

## 8. Fases de entrega (cada uma com critério de aceite)

| Fase | Entrega | Aceite |
|---|---|---|
| F0 | Visualizador (página separada, D39) | Mostra as 3 camadas das 592 memórias de teste |
| F1 | Migration + backfill + versões | Testes de migration; backfill confere com `context_turn`; nada perde dado |
| F2 | Catálogo + sentido + grafo + `busca.ts` (etapas 0–5) num **seletor novo** ligado ao avaliador | Avaliador roda `--seletores grafo`; tempo < 200 ms; estabilidade 100% |
| F3 | Bibliotecário (passada sobre o acervo de teste) | Temas, níveis, ligações e arquivos gerados; visualizador mostra o resultado |
| F4 | Memorista novo (parecidas pela busca, tema, importância, contexto, ligações) | Testes; repetidas novas = 0 no teste de gravação |
| F5 | Degraus de IA + ferramenta `buscar_memoria` | Nota ≥ 90% com tokens médios muito abaixo de 60 mil |
| F6 | Ligar no app de teste atrás de opção; erro ou > 1 s → seletor de hoje (Sonnet) naquela mensagem (D46) | Bateria (3 repetições) contra D24; app principal intocado |

## 9. Como medir

Ambiente controlado (`%USERPROFILE%\agent-code-ambiente`, 592 memórias, 20 pedidos, gabarito com
"uma de" para repetidas, juiz Sonnet), 3 repetições, contra D24. Tokens é a métrica de custo
principal. Nenhum dado de teste entra no repositório.

## 10. Riscos e regras de segurança

- **Cofre (D45):** nenhum valor do cofre no índice de busca, no grafo, nos arquivos gerados, no visualizador
  ou nos logs; segredos seguem como `{{secret:nome}}`. Um teste automático falha se algum valor aparecer.

- Tema errado na etapa 0 corta memória certa → a etapa 4 (temas ligados) e a ferramenta são a rede.
- Acervo de teste sem dados de uso → `usadas_juntas` e níveis por uso só se validam com o app de teste
  em uso real (P22).
- `resources/agent.md` sem espaço (REGISTRO §5): a instrução da ferramenta nova exige enxugar outra.

## 11. Checklist — o que dá para fazer sem o acervo de teste (Mac, a partir de 26/11)

O acervo de teste (592 memórias, 20 pedidos com gabarito) ficou no Windows. Tudo abaixo anda sem ele: o
código é testado com um **acervo fictício** no repositório, e a medição contra a linha de base (D24) fica
para quando o acervo estiver à mão (grupo H). Ordem sugerida: A → B → C → D → E → F → G.
Legenda: `[ ]` a fazer · `[~]` em andamento · `[x]` feito (com a prova ao lado).

### A. Revisão da spec (P8)
- [x] A1 Revisar com o Erick: metas (§1), estrutura (§3), banco (§4), módulos (§5), caminho (§6), bibliotecário (§7), fases (§8). — 26/11
- [x] A2 Registrar os ajustes como decisões novas no `REGISTRO.md` e marcar P8 como feito. — D41–D46

### B. Acervo fictício para testar sem dado real
- [x] B1 Ampliar `scripts/medicoes/ambiente-memorias/memorias-ficticias/` para ~60 memórias que imitem os
      problemas do acervo real: soltas na raiz, repetidas, contraditórias, com e sem data, temas genéricos
      (ex.: padaria, horta, relatório) e gerais (idioma, jeito de responder). — 26/11: 30 memórias
- [x] B2 Casos com gabarito para elas (mesmo formato de `casos-exemplo.json`), incluindo "uma de" para repetidas. — `casos-ficticios.json`, 9 casos
- [x] B3 Nenhum dado real no repositório (conferir antes de cada commit).

### C. Banco (F1)
- [ ] C1 Migration nova em `postgresMigrations.ts` com as colunas e tabelas do §4 (local e nuvem; nunca à mão).
- [ ] C2 Histórico de versões (D25): toda alteração pelo serviço de memória grava `memory_versions` com autor e motivo.
- [ ] C3 Backfill de `memory_usage`, `use_count` e `last_used_at` a partir de `context_turn.memories_json`.
- [ ] C4 Testes de migration (sobe, roda duas vezes sem erro, não perde dado) e do backfill.

### D. Memorista revisado (F4) — o modelo roda normalmente e tudo funciona
- [ ] D1 **Conferir o memorista de hoje, de ponta a ponta, no app do Mac:** depois dos observadores enxutos
      (`observerQuery.ts`, sem ambiente do Claude Code), ele ainda recebe o pedido completo, responde no
      formato esperado e grava pelo serviço de memória. Prova: conversa curta no app → diagnóstico
      `analysis-finished` → memória nova no acervo e no banco.
- [ ] D2 Conferir os caminhos de falha: filtro do TypeSafe, intervalo de 60 s, limite de uso da conta
      (troca de conta) e a reserva no GPT (`gpt-luna`). Nada disso pode travar a conversa.
- [x] D3–D7 **Feitos em 27/11 (Windows)**, ver D50 no `REGISTRO.md`: parecidas por palavras (`memoria/parecidas.ts`),
      resposta em JSON com tema/importância/gatilhos/termos/contexto/ligações (`memoristaPrompt.ts`), cabeçalho completo
      (`memoria/cabecalho.ts`), ligações no cabeçalho (sem tabela nova), testes em `memoria/layoutNovo.test.ts`. D1, D2 e D8
      (conferir no app de ponta a ponta e medir custo) seguem abertos.
- [ ] D3 **Parecidas pela busca local:** em vez das 40 primeiras do índice, o memorista recebe as ~10
      memórias mais parecidas com o turno (catálogo + sentido, peças do grupo E/F2). Causa das repetidas.
- [ ] D4 **Decisão segundo `REGRAS-MEMORIA.md` §2:** mesmo assunto → COMPLEMENTA (versão nova); correção do
      usuário → COMPLEMENTA com o fato certo; conflito sem vencedor → grava e liga com `contradiz`; assunto
      novo → NOVA na pasta das parecidas; na dúvida, não grava.
- [ ] D5 **Campos novos na saída do modelo:** tema, importância 1–5 (D38), contexto (projeto + o que se fazia,
      D34) e ligações (`relacionada`/`contradiz`/`substitui`). **No cabeçalho do arquivo: data de criação,
      data de modificação e tema (D43).** O memorista nunca escolhe o nível (regra).
      Prompt (`memoristaPrompt.ts`) e leitura da resposta atualizados juntos, com testes.
- [ ] D6 Gravação com versão (C2) e ligações (`memory_links`), sempre pelo serviço de memória.
- [ ] D7 Testes com o acervo fictício: gravar turnos repetidos e contraditórios → **0 repetidas novas**;
      conflito vira par ligado.
- [ ] D8 Custo: tokens e tempo do memorista por turno antes × depois (bateria normal, 3 repetições).

### E. Bibliotecário (F3) — construção

**27/11 (Windows):** feitos E1 (agenda própria de 1 h, ver D50), E2 (simulação é o padrão), E4 (soltas no tema +
grupos novos só no relatório), E5 (repetidas por sentido ≥ 0,95, sem LangChain), E7 em parte (pasta errada e repetida;
conflito sem ligação ainda não), E10 (IA pelo caminho dos observadores, 1 lote de até 10 por passada) e E11
(`orquestracao/bibliotecario.test.ts`). Abertos: E6 (`usadas_juntas` precisa de `memory_usage`, grupo C), E8, E9.
Código: `orquestracao/bibliotecario.ts`, `bibliotecarioAgenda.ts`, `bibliotecarioApp.ts`.
- [ ] E1 Módulo `src/main/memoria/orquestracao/bibliotecario.ts`, rodando **de 1 em 1 hora**, fora da conversa.
      **Evolui o curador diário** (`memoryCurator.ts`, D12) em vez de criar um segundo agendador.
- [ ] E2 **Modo simulação:** a passada mostra o que faria (temas, junções, ligações, níveis) sem gravar,
      para o Erick aprovar antes de ligar de verdade.
- [x] E3 Níveis por regra (`niveis.ts`, `REGRAS-MEMORIA.md` §4): fast / curto / médio / longo; observações não envelhecem.
- [~] E4 **Soltas no tema certo:** primeiro mecânico (perfil de cada tema por sentido, com folga clara);
      só as incertas vão ao modelo. `geral` fica só com o que vale para tudo (D33). — 26/11: parte mecânica feita em
      simulação (`orquestracao/bibliotecarioTemas.ts`); no acervo de mentira 10 de 14 sem tema foram para o tema certo e
      as gerais ficaram em `geral`. Louvain (`gruposSemTema`) pronto, ainda não ligado. Falta a IA nas incertas
- [ ] E5 Repetidas: achar pares parecidos (LangChain.js + sentido local, D31) e juntar → versão nova na que
      fica, `substitui` na outra (aposentada, nunca apagada).
- [ ] E6 Ligações: `parecida` (sentido) e `usadas_juntas` (de `memory_usage`, com decaimento); força entre
      temas; Louvain sugere temas novos e fusões.
- [ ] E7 Conferência do memorista desde a última passada: pasta errada, repetida, conflito sem ligação.
- [ ] E8 Importância ajustada pelo uso (D38) e resumo do longo prazo (D12, RAPTOR) — este por último.
- [ ] E9 Regenera os arquivos de nível a partir do banco (D37) e registra a passada em `bibliotecario_rodadas`.
- [ ] E10 IA do bibliotecário só pelo caminho do app (`observerQuery.ts`, login do Claude, sem chave de
      API), com modelo configurável e **teto de chamadas por passada**.
- [ ] E11 Testes com o acervo fictício: as soltas ganham tema, repetidas viram uma, nada é apagado,
      a simulação não grava.

### F. Busca no grafo (F2) — código e testes
- [x] F1 `catalogo.ts` (MiniSearch: fichas de memória e de tema).
- [x] F2 `sentido.ts` (transformers.js, reaproveitando `memoryRanker.ts`, com cache dos vetores).
- [x] F3 `grafo.ts` (graphology: temas, memórias, PageRank personalizado).
- [x] F4 `busca.ts` (etapas 0–5 do §6) como **seletor novo** no avaliador (`--seletores grafo`). — 26/11, com
      `--com-bibliotecario`, `--pastas-genericas` e cortes ajustáveis (`--max-grafo`, `--corte-relativo`, `--corte-sentido`)
- [x] F5 Testes com o acervo fictício: tempo < 200 ms, mesma escolha em repetições (estabilidade 100%),
      `contradiz` em par, `substitui` só a vigente. — 12 testes. Avaliador real no acervo de mentira (sem juiz):
      nota 62%, **cobertura 89%** (local-hibrido 59%), precisão 55% (extras demais), 4 ms, estabilidade 100%

### G. Visualizador
- [ ] G1 Passar a ler os temas, níveis e ligações gravados pelo bibliotecário (não só a pasta e a data do texto).
- [ ] G2 Rodar com o acervo fictício para conferir as 3 camadas.

### H. Depende do acervo de teste (fica para quando ele estiver à mão)
- [ ] H1 Conferência rápida das 269 memórias em `geral`: quantas têm tema claro × quantas são gerais de verdade.
- [ ] H2 1ª passada do bibliotecário no acervo de teste (P23) + visualizador do resultado.
- [ ] H3 Medir o seletor `grafo` contra a linha de base D24 (nota ≥ 90%, tokens ~0, < 200 ms, estabilidade 100%), 3 repetições.
- [ ] H4 Medir o memorista novo: repetidas novas no teste de gravação.
- [~] H5 Degraus de IA + ferramenta `buscar_memoria` (F5) e ligar no app Homol atrás de opção (F6). — 27/11: IA de
      retaguarda feita e medida (`orquestracao/degraus.ts`, seletor `grafo-ia`), só com Sonnet (degrau Haiku e
      ferramenta `buscar_memoria` em aberto); ligar no app em aberto (P37)

### I. Medido além do plano (26–27/11)
- [x] I1 Acervo caótico (600 memórias de mentira, pior cenário) — `gerar-acervo-caotico.mjs`; achou e corrigiu o piso de
      sentido, os vizinhos sem relação e o filtro por tema (D47 proposta).
- [x] I2 Pedidos reais (81) e memórias reais (73), fora do repo — `ambiente-real/`; Sonnet hoje 43% × retaguarda 79%.
- [x] I3 Layout novo das memórias (gatilhos e termos) — `gerar-gatilhos.ts`; 75% → 79% (D48 proposta).
- [ ] I4 Metas de qualidade (90% com IA, 75% sem IA) ainda não atingidas — ver `REGISTRO.md` §4f (M1–M9).
