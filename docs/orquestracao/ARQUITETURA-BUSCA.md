# Arquitetura completa da busca de memórias (P63 — aprovada pelo Erick em 28/11/2026)

Junta o que já foi decidido (D26, D30–D38, D41, D46, D56, D60–D62, D68, P55) numa arquitetura só,
alinhada à cadeia **memorista → bibliotecário → busca**. Quase tudo já existe em código; o que é
novo está marcado **[novo]**.

Princípio: **trabalho pesado fora da conversa, decisão barata na conversa, IA só na dúvida.**

```
 ESCRITA (na hora)          ORGANIZAÇÃO (de 1 em 1 h)              BUSCA (a cada mensagem, < 200 ms)
 ┌──────────────┐          ┌──────────────────────────┐          ┌───────────────────────────────┐
 │  Memorista   │ .md com  │      Bibliotecário       │  índice  │ E0 estado da conversa         │
 │ grava/complt │─cabeçalho│ tema · nível · repetidas │──pronto─▶│ E1 recuperação (acervo todo)  │
 │ (parecidas   │─────────▶│ ligações · catálogo ·    │ (troca   │ E2 regras do grafo            │
 │  por palavra)│          │ vetores · grafo de temas │ atômica) │ E3 modelo dá a probabilidade  │
 └──────────────┘          └──────────────────────────┘          │ E4 cascata: decide | Sonnet   │
        ▲                              ▲                          │ E5 montagem + plano de volta  │
        │                              │  modelo novo (JSON),      └──────────────┬────────────────┘
        │                              │  só se ganhar no gabarito                │ registro de uso
        │                       ┌──────┴───────────────┐                          │
        └───────────────────────│ APRENDIZADO (offline)│◀─────────────────────────┘
                                │ uso real + gabarito  │
                                └──────────────────────┘
```

## 1. Escrita — memorista (já existe, D43/D48/D50)

- Grava o `.md` com cabeçalho: `tema`, `gatilhos`, `termos`, `criada`, `modificada`, `importancia` (1–5),
  `contexto`, ligações `contradiz` / `substitui` / `relacionadas`.
- Antes de gravar, vê as ~10 mais parecidas **por palavras** (MiniSearch, sem RAM extra) e complementa
  em vez de duplicar.
- Fora do caminho da mensagem.

## 2. Organização — bibliotecário (de 1 em 1 h, fora da conversa)

Produz o **índice pronto** que a busca só lê. Monta numa pasta nova e troca de uma vez (atômico): a
conversa nunca espera nem vê índice pela metade. **[novo: a troca atômica e o índice num lugar só]**

| Peça do índice | Como | Estado |
|---|---|---|
| Fichas + catálogo (palavras) | MiniSearch sobre título, gatilhos, termos, contexto | existe |
| Vetores de sentido | **e5-small**, texto ("passage:") e cada gatilho ("query:"), cache por conteúdo | existe |
| **Um modelo de sentido só** | tirar o MiniLM do bibliotecário (resto da P55) | **[novo]** −~1 GB de RAM |
| e5 quantizado (`q8`) | medido em 29/11: q8/q4/fp16 gastam **mais** RAM que o fp32 no onnxruntime-node | descartado |
| Tema de cada memória | regra de certeza + catálogo do usuário (D63/D64); `geral` para o que vale para tudo (D33) | existe |
| Nível | fast / curto / médio / longo pela data; **observações não envelhecem** (D35) | existe (por dentro) |
| Arquivos por nível dentro do tema | visão gerada para o Erick ler e para o visualizador (D30/D43), não substitui os `.md` | feito (29/11) — `<userData>/bibliotecario/arvore/` |
| Repetidas | e5 ≥ 0,93 + mesmos números + ≥ 40% palavras em comum; aposenta, nunca apaga | existe (P55) |
| Grafo de memórias | `contradiz`, `substitui`, `relacionada` (memorista); `parecida`; `usadas_juntas` (uso real, P42) | existe, falta `usadas_juntas` |
| Grafo de temas | perfil do tema = média dos vetores; força da ligação entre temas; Louvain sugere tema novo/fusão | existe |
| Modelo de decisão | JSON pequeno treinado offline (seção 4), com versão | **[novo]** |

## 3. Busca — a cada mensagem (0 tokens até E4)

**E0 · Estado da conversa** (existe, D32/D61/D68)
- Tema da conversa: descoberto no começo, a conversa **emenda** nele; troca só com folga clara.
- Assunto: as últimas mensagens viram um vetor; a busca usa **0,25 pedido + 0,75 assunto**, por isso
  "continua" ou "e o 56?" ainda acham a memória do trabalho em andamento.
- Momento do pedido (perguntando, codando, testando…) vira característica, não regra.

**E1 · Recuperação ampla** (existe, D56/D60)
- **Acervo todo**, sem filtro de tema e sem descer pela árvore (descer perdia a certa em 40–77%).
- Palavras (MiniSearch/BM25) + sentido (e5, maior entre texto e gatilhos), cálculo direto
  (600 × 384 multiplicações < 1 ms — busca vetorial aproximada só acima de ~10 mil memórias).
- Junta as duas listas por posição (**RRF com pesos calibrados**) → **8 candidatas**. (30 medido em 29/11 e descartado: teto 98,1%, mas a cascata caiu para 82,1% com 92% na IA.)
- `sempre` vai sempre (como hoje).

**E2 · Regras do grafo** (regras duras, antes do modelo) **[novo]**
- `substitui`: a antiga sai, entra a nova.
- `contradiz`: as duas nunca vão juntas; fica a mais nova (ou as duas vão para a IA decidir).
- `usadas_juntas` forte (quando P42 tiver dado): traz a parceira como candidata.
- PageRank personalizado continua desligado até haver ligações de uso (D60: sem ganho hoje).

**E3 · Modelo dá a probabilidade de cada candidata** **[novo — o coração da proposta]**
- Características (contrato já em `arvore.ts`): posição e nota em palavras, cosseno com texto e com
  gatilhos, distância para a melhor, **do tema da conversa**, força do tema ligado, **nível**,
  **importância**, idade, tamanho do pedido, momento. Ou seja: **cada coisa que o memorista e o
  bibliotecário gravam vira um sinal** — a árvore das memórias entra aqui, como pista, não como filtro.
- Modelo: **regressão logística** (estável com poucos dados) e **árvore rasa** (3–4 níveis, regras
  legíveis); fica o que medir melhor. Exportado como JSON, lido pelo app sem dependência nova.
- Saída: probabilidade calibrada (0–1) por candidata.
- Depois, com ≥ 300 pedidos rotulados: **LightGBM** (ranker), via `onnxruntime-node` (já instalado).
- Opcional: **cross-encoder** local pequeno nas 8 melhores, como mais uma característica — só se o
  modelo sozinho não bater a meta (custa ~200–500 MB de RAM; estimativa, medir).

**E4 · Cascata de decisão** **[novo]**
| Situação | Decisão | Tokens |
|---|---|---|
| Candidata com probabilidade ≥ limite alto | vai, sem IA | 0 |
| Todas abaixo do limite baixo | **nenhuma**, sem IA (54% dos pedidos reais não precisam, D60) | 0 |
| Entre os dois | **zona de dúvida** → Sonnet com instrução v3 vê as 8 melhores (já existe, `escolhaNova.ts`) | ~3,3 mil |

- Os dois limites são calibrados nos 81 pedidos conferidos para o acerto total ficar **≥ 83,7%**
  (Sonnet v3 hoje) com o **mínimo de chamadas**. Máximo de 3 memórias por mensagem.

**E5 · Montagem e plano de volta** (existe, D46)
- Ordem no prompt: observações e regras primeiro, depois por importância; corta por orçamento de tokens.
- Qualquer erro ou mais de **1 s**: aquela mensagem usa o seletor de sempre (Sonnet sobre o acervo).

## 4. Aprendizado — offline, nunca na conversa

1. **Registro de uso** (P42) por mensagem: candidatas, características, probabilidades, decisão,
   se a IA foi chamada, tokens, versão do modelo. Sem o texto do pedido no banco compartilhado.
2. **Rótulos:** gabarito conferido pelo Erick (D68) + amostra nova conferida de tempos em tempos.
   Decisões do Sonnet na zona de dúvida **não** viram rótulo sozinhas (erro do Sonnet viraria regra).
3. **Treino** em Python (scikit-learn), teste **agrupado por pedido** (o mesmo pedido nunca no treino
   e no teste).
4. **Portão:** o modelo novo só substitui o atual se ganhar no gabarito fixo. Senão, fica o atual.

## 5. Metas e o que medir (D41 ajustada)

| Medida | Meta |
|---|---|
| Acerto (nota do gabarito D68) | ≥ 83,7% (igual ou melhor que Sonnet v3) |
| Quieto quando não precisa | ≥ 90% |
| Mensagens que chamam a IA | ≤ 50% (hoje 100% na "Busca + Sonnet") |
| Tokens por mensagem (média) | ≤ 1,7 mil (hoje ~3,3 mil) |
| Tempo da busca sem IA | < 200 ms |
| RAM dos modelos locais | um modelo de sentido só |

## 6. Bibliotecas

| Papel | Biblioteca | Estado |
|---|---|---|
| Palavras | MiniSearch | instalada |
| Sentido | @huggingface/transformers (e5-small) / onnxruntime-node | instaladas |
| Grafos | graphology + louvain + metrics | instaladas |
| Modelo de decisão (treino) | scikit-learn | `scripts/arvore/requirements.txt` |
| Modelo de decisão (app) | JSON próprio (`arvore.ts`); depois ONNX | existe |
| **Não usar agora** | banco vetorial, Neo4j, LangChain (D31), redes neurais em grafo, rerankers grandes | — |

## 7. Ordem de construção (cada passo medido antes e depois)

**Regra do Erick (28/11):** tudo o que for implementado é testado com as memórias reais (78, formato novo, `~/agent-code-medicao-reorg`) e os 81 pedidos conferidos (D68), antes de ir para o app. Acervos fictícios (caótico) só como teste extra.


1. Treinar regressão + árvore rasa nos 81 pedidos e calibrar a cascata (E3–E4). **0 tokens.**
2. Regras do grafo (E2) e 30 candidatas na recuperação (E1). **0 tokens.** (30 descartado, ver 7b.)
3. Um modelo de sentido só + e5 quantizado. **0 tokens**, ganho de RAM. (Um modelo só: feito. Quantizado: descartado, ver 7b.)
4. Índice pronto com troca atômica no bibliotecário + arquivos por nível e visualizador (P56).
5. Ligar no app atrás da opção que já existe; registro de uso (P42); medir no uso real.
6. Com volume: LightGBM, `usadas_juntas` e PageRank por uso.

## 7b. Estado em 29/11

- **Feito:** E1 (8 candidatas, mesmas do Sonnet), E2 (`substitui` e `contradiz`), E3 em **observação** (`escolhaModelo.ts` + `modeloEscolha.json`), registro de uso (`registroUso.ts`, P42), bibliotecário só no e5.
- **Medido (81 pedidos, características do app):** Sonnet 84,5% × cascata 85,8% com 69% na IA. Meta (≤ 50% na IA) ainda não.
- **30 candidatas (29/11): descartado** — teto sobe para 98,1%, mas a cascata cai para 82,1% com 92% na IA; fica em 8.
- **e5 compactado (29/11): descartado** — q8 ~760 MB × fp32 ~580 MB com o modelo carregado; só mais rápido (4 × 7 ms, irrelevante).
- **Índice pronto com troca atômica (29/11): feito** — a mensagem usa o índice anterior enquanto o novo é montado; refazer caiu de ~5 s para ~60 ms (gatilhos guardados).
- **Árvore por nível + visualizador (29/11): feito** (P56).
- **Falta:** ligar a decisão do modelo quando o uso real confirmar.

## 8. Decisões (aprovadas em 28/11)

1. **Níveis × modelos.** D30 dizia Haiku em observações/fast, Sonnet em curto/médio, Opus em médio/longo.
   Depois ficou "Sonnet em tudo que importa". Proposta: **um modelo só (Sonnet) na zona de dúvida;
   o nível vira sinal do modelo de decisão** — três modelos seriam três calibrações e três custos.
2. **Observações e fast do tema entram direto ou como candidatas com vantagem?** Proposta: como
   candidatas com vantagem (o modelo aprende o peso) — mandar direto encheu o prompt nos testes.
3. **Arquivos por nível:** confirmar que são **visão gerada** (os `.md` continuam sendo a memória, D43).
