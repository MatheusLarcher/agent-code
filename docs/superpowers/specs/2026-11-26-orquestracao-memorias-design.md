# Spec — Orquestração de memórias: árvore, grafo, decisão e busca (P8)

Data: 26/11/2026 · Status: **rascunho para revisão do Erick** · Fonte das decisões: `docs/orquestracao/REGISTRO.md`
(D6, D8–D14, D23–D40), `GRAFO-BUSCA.md`, `REGRAS-MEMORIA.md`, `BANCO.md`.

## 1. Objetivo

Trocar a escolha de memórias de hoje (Sonnet lê os cabeçalhos de todas as memórias a cada mensagem:
~60 mil tokens, 4,9 s, nota 93% — linha de base D24) por uma **busca sem IA no caminho da mensagem**
(D6), apoiada numa **árvore de temas e níveis** e num **grafo**, organizada fora da conversa pelo
**memorista** e pelo **bibliotecário**. IA na escolha só como reforço, em degraus, quando a busca
estiver insegura (D36).

**Metas (medidas no ambiente controlado, 20 pedidos × 3 repetições, juiz Sonnet):**
- tokens de entrada por mensagem gastos para escolher: **~0** no caso normal (hoje ~60 mil);
- tempo de escolha: **< 200 ms** sem IA (hoje 4,9 s);
- nota: **≥ 90%** (hoje 93%), sem extras que atrapalham;
- estabilidade (mesma escolha nas 3 repetições): **100%** sem IA (hoje 30%).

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
- **Banco = fonte da verdade.** Arquivos de nível são **gerados** do banco. Índice de busca e grafo
  vivem na memória do app e são refeitos a cada passada do bibliotecário.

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
vez das 40 primeiras do índice (D26); gravar tema, importância, contexto e ligações (REGRAS §2–3).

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
| F6 | Ligar no app de teste atrás de opção | Bateria (3 repetições) contra D24; app principal intocado |

## 9. Como medir

Ambiente controlado (`%USERPROFILE%\agent-code-ambiente`, 592 memórias, 20 pedidos, gabarito com
"uma de" para repetidas, juiz Sonnet), 3 repetições, contra D24. Tokens é a métrica de custo
principal. Nenhum dado de teste entra no repositório.

## 10. Riscos

- Tema errado na etapa 0 corta memória certa → a etapa 4 (temas ligados) e a ferramenta são a rede.
- Acervo de teste sem dados de uso → `usadas_juntas` e níveis por uso só se validam com o app de teste
  em uso real (P22).
- `resources/agent.md` sem espaço (REGISTRO §5): a instrução da ferramenta nova exige enxugar outra.
