# Arquitetura da seleção de memórias do Agent Code

**Estado em 30/11/2026, versão 0.1.201.** Este documento descreve, para quem não acompanhou as
conversas, **como o app escolhe quais memórias acompanham cada mensagem**: quem escreve as memórias,
quem as organiza, como a busca acontece a cada mensagem, como tudo isso é observado e como o sistema
aprende. Cada parte diz **o que é**, **por que é assim** (com a decisão e os números que a sustentam)
e **onde está no código**. As decisões citadas (D30, D72, D84…) estão no [`REGISTRO.md`](REGISTRO.md)
com todos os números; o que falta fazer está no [`CHECKLIST.md`](CHECKLIST.md); o que foi feito no fim
de semana de 28 a 30/11, em ordem, está em [`FIM-DE-SEMANA-2026-11-28-a-30.md`](FIM-DE-SEMANA-2026-11-28-a-30.md).

O plano anterior deste arquivo (aprovado em 28/11, P63) foi seguido em parte e corrigido em outra
parte; a seção 8 explica o que mudou em relação a ele e ao desenho original do usuário (D30, D36).

---

## 0. Visão geral

Princípio, do usuário: **primeiro o algoritmo, sempre; a IA só quando precisar.** E a árvore desce em
degraus — não olha níveis de memória que não têm necessidade de olhar.

```
 ESCRITA (na hora, em paralelo)     ORGANIZAÇÃO (de 1 em 1 h)          BUSCA (a cada mensagem)
 ┌───────────────────────┐          ┌───────────────────────────┐      ┌──────────────────────────────────┐
 │ Memorista             │  .md com │ Bibliotecário             │      │ 1 palavras-chave                 │
 │ grava / complementa   │─cabeçalho│ temas · repetidas ·       │      │ 2 tema (votação das 5 primeiras) │
 │ tipo, tema, gatilhos, │─────────▶│ layout antigo · catálogo ·│      │ 3 descida em degraus:            │
 │ observação, ligações  │          │ árvore por nível (visão)  │      │   obs+fast → curto → médio →     │
 └───────────────────────┘          └───────────────────────────┘      │   longo → regras gerais          │
                                                                       │   chance ≥ 0,8 → PARA e decide   │
            Banco na nuvem (Neon) = fonte da verdade das memórias       │ 4 nada forte → IA (Sonnet) vê 8: │
            Arquivos .md = a memória; vetores e índice em disco         │   tema (+2º) + gerais + 2 de fora│
                                                                       │ 5 regras do grafo · já enviada   │
                                                                       └───────────────┬──────────────────┘
                                                                                       │ registro de uso
 APRENDIZADO (fora da conversa)                     OBSERVAÇÃO                          ▼
 ┌──────────────────────────────┐      ┌───────────────────────────────────────────────────────────┐
 │ modelo de decisão (regressão)│◀─────│ Monitor (aba Memórias): árvore, grafo, painel de tempos,  │
 │ treino com portão nos 81     │      │ navegador do PC · busca resumida embaixo de cada mensagem │
 │ pedidos conferidos           │      └───────────────────────────────────────────────────────────┘
 └──────────────────────────────┘
```

Números de hoje (81 pedidos reais conferidos pelo usuário, D68; medidos sem gastar tokens, com as
respostas do Sonnet já salvas — detalhe na seção 5):

| Medida | Antes do fim de semana | Hoje |
|---|---|---|
| Mensagens que chamam a IA para escolher | 81 de 81 | **26 de 81 (−68%)** |
| Tokens da escolha por mensagem (média) | ~3,7 mil | **~1,2 mil** |
| Memória necessária que ficou de fora | 5 de 45 | **4 de 45** |
| Pedido que não precisava de memória e ficou sem | 29 de 36 | 26 de 36 |
| Tempo da escolha quando a árvore decide | — | **0,04–0,3 s** |

---

## 1. Escrita — o memorista

**O que é.** Um observador que roda em paralelo a cada turno da conversa (não segura a resposta) e
decide se algo do turno merece virar memória de longo prazo. Código: `src/main/memoria/memorista.ts`,
regras e prompt em `memoristaPrompt.ts`, cabeçalho em `cabecalho.ts`.

**O que ele grava** (layout novo, D43/D48/D49): o `.md` com um cabeçalho para **achar** a memória e o
corpo completo (nunca resumido):

| Campo | Para que serve |
|---|---|
| `type` | Tipo: instrução, preferência, conhecimento, decisão, infra, correção (memórias importadas do Claude Code usam feedback, project, reference, user). Vira a **cor** da memória no Monitor |
| `tema` | O assunto (projeto ou área): pelo ASSUNTO, não pela pasta onde nasceu (D61); só com certeza — sem certeza fica sem tema para o bibliotecário decidir |
| `nivel: observacao` | **Novo (30/11).** Marca particularidade permanente do tema (regra, convenção, preferência que vale sempre). Observação não envelhece e é olhada primeiro (D35). Na dúvida, o memorista não marca |
| `gatilhos` | 3 a 6 jeitos de o usuário pedir algo em que a memória importa, com as palavras dele |
| `termos` | Nomes próprios, siglas, números, sinônimos |
| `importancia` | 1–5 (5 = esquecer causa erro) |
| `criada` / `modificada` | Datas (o banco também guarda — D42) |
| `contexto` | Projeto e o que se estava fazendo quando a memória nasceu (D34) |
| `contradiz` / `relacionadas` | Ligações com outras memórias (só caminhos que existem) |

**Antes de gravar**, vê as ~10 memórias mais parecidas **por palavras** (sem gastar RAM com modelo) e
complementa uma existente em vez de duplicar. Nunca grava segredo (cofre, D45).

**Onde as memórias ficam.** O banco na nuvem (Neon) é a fonte da verdade (D37). A pasta de memórias
(`~/Documents/agent-code/memories` no Mac) tem os `.md`; a cada abertura o app adota no banco os
arquivos que ainda não estão lá (`memoryRuntime.ts`, `reconcile`). Foi assim que, em 30/11, as 4
memórias do Claude Code que faltavam subiram para o servidor.

---

## 2. Organização — o bibliotecário

**O que é.** Uma passada de hora em hora, fora da conversa, que organiza o acervo sem nunca apagar
nem mudar o texto de uma memória (uma trava confere isso antes de gravar). Código:
`src/main/memoria/orquestracao/bibliotecario*.ts`; relatório em `<dados do app>/bibliotecario/`.

| Tarefa | Como | Decisão |
|---|---|---|
| Tema de cada memória | Só com certeza: o sentido (e5) e as palavras do catálogo precisam apontar o mesmo tema; senão fica no relatório | D63, D64, D65 |
| Catálogo de temas | `bibliotecario/temas.md` (uma linha por tema com as palavras dele); o usuário pode editar; o bibliotecário nunca muda linha escrita por ele | D64, D67 |
| Repetidas | Sentido e5 ≥ 0,93 **e** mesmos números **e** ≥ 40% de palavras em comum; a mais nova fica, a outra é aposentada (nunca apagada); duas que se contradizem nunca são juntadas | P55 |
| Layout antigo | Memória sem gatilhos passa pelas regras do memorista (IA, lote de 10) antes de qualquer decisão mecânica | D66, D67 |
| Pasta por tema e nível | Cada memória (um arquivo cada) mora em `<tema>/<nível>/<nome>.md` da pasta de memórias (`rapidas`, `curto-prazo`, `medio-prazo`, `longo-prazo`, `observacoes`). O bibliotecário cria no lugar novo, aposenta a antiga só depois e corrige os links das outras; até 40 por passada; só muda quem já tem data no cabeçalho (substitui a visão `arvore/` da P56, pedido de 15/12/2026) | P56 |
| Grafo de temas | Força entre temas = semelhança dos perfis **centrados** (sem centrar, todo par dava 0,83–0,98) | D84 |
| Um modelo de sentido só | Tudo no e5 (o MiniLM saiu: ~700 MB de RAM a menos) | P55, P63 |

---

## 3. Busca — a cada mensagem

### 3.1 Preparo do índice (antes da 1ª mensagem e quando algo muda)

**O que é.** A busca precisa das fichas das memórias, dos vetores de sentido (e5) do texto e de cada
gatilho, do catálogo de palavras (MiniSearch) e dos grafos. Código: `preparar.ts`, `escolhaNova.ts`
(`buscaPreparada`).

- **Troca atômica:** quando uma memória muda, a mensagem usa o índice anterior, inteiro, enquanto o
  novo é montado; troca quando fica pronto. A conversa nunca vê índice pela metade nem espera.
- **Vetores em disco:** os das memórias (por conteúdo) e, desde 30/11, também os dos gatilhos
  (`gatilhos-<modelo>.json`). Medido no app: a preparação levava **38,7 s** a cada abertura (os ~400
  gatilhos eram recalculados); agora **59 ms** da 2ª abertura em diante (D79).
- **Modelo de sentido** baixado uma vez para a pasta de dados (não dentro do app) e carregado 15 s
  depois de abrir, para a 1ª mensagem não esperar (D79).
- **Nível pelo uso (novo, 30/11):** o nível de cada memória sai da data mais recente entre criação,
  modificação e **último envio** (lido do registro de uso). Memória usada hoje vira fast e é olhada
  primeiro na mensagem seguinte (D85). O índice é refeito quando o registro muda (~60 ms).
- Níveis: fast ≤ 1 dia · curto ≤ 7 dias · médio ≤ 60 dias · longo > 60 dias ou sem data ·
  observação (do cabeçalho, não envelhece).

### 3.2 O caminho da árvore (sem IA)

Código: `descida.ts` (`descerPorNivel`), chamado por `escolhaNova.ts`.

1. **Palavras-chave.** As palavras da mensagem que existem nas memórias e são raras no acervo
   (entidades, termos do catálogo). Sem nenhuma na mensagem ("continua", "e o 56?"), usa as da conversa.
2. **Tema.** Votação entre as 5 memórias que a busca acha primeiro, olhando a mensagem e a conversa
   (pedido 25% + assunto da conversa 75%, D61). Uma entidade da mensagem que aponte um tema com folga
   manda nele; no início da conversa, uma palavra que só existe num tema também (D74). Se o 2º tema da
   votação tiver pelo menos 60% dos votos do 1º, ele também entra no que a IA vê (votação apertada).
   Medido: tema certo em 88,9% dos 81 pedidos (D72).
3. **Descida em degraus dentro do tema**, na ordem do desenho do usuário (D30/D36):
   **observações + fast → curto → médio → longo → regras gerais**. A busca roda uma vez no acervo todo
   (20 candidatas, onde o modelo foi calibrado) e a descida percorre os níveis nessa ordem. Para cada
   candidata, o **modelo de decisão** (regressão logística sobre 19 sinais — posição e notas de
   palavras e sentido, tema, importância, idade…; `escolhaModelo.ts`, `modeloEscolha.json`) dá a chance
   de 0 a 1 de ser a memória certa. **Achou chance ≥ 0,8: para naquele degrau e decide sozinho** (D77).
   Os degraus de baixo nem são olhados (só as regras gerais, que valem sempre).
4. **Regras do grafo:** memória substituída por outra nunca vai; duas que se contradizem nunca vão
   juntas (fica a mais nova).

### 3.3 A IA, só na dúvida

Quando nenhum degrau teve candidata forte (~1 em cada 3 mensagens nos 81 pedidos), o **Sonnet** decide
com a instrução v3 (D68: "nenhuma" é uma resposta válida; a memória do trabalho em andamento vem
junto mesmo em mensagem curta). Ele vê **8 candidatas**:

- as melhores do **tema** (e do 2º tema, se a votação foi apertada) e das **regras gerais**;
- mais **as 2 melhores de outros assuntos**, como rede de segurança (D84). Motivo medido: nos casos
  que vão à IA o tema costuma estar errado — vendo só o tema, a memória certa ficava de fora em 4 de 8
  casos; com as 2 de fora, 7 de 8 (igual ao acervo todo, com 2 memórias de outro assunto em vez de ~5).
  No Monitor, essas aparecem marcadas "outro tema".

Se a IA falha (erro, sem resposta válida), o app volta ao seletor de sempre (o Sonnet lendo todos os
cabeçalhos). Não há opção em Configurações: a busca nova é a seleção única (pedido do usuário).

### 3.4 Controle de "já enviada"

Memória que já foi na mesma conversa e não mudou não vai de novo (`InjectedMemoryLedger`). Memória
entregue pelo gancho (ver 3.5) não fica no histórico, então sai desse controle e pode voltar na
mensagem seguinte (D81).

### 3.5 O envio não espera (velocidade)

Medido no log de tempos (`sessions.log`, linhas `turn-timing`): antes de o agente começar havia ~2,7 s
de preparo **em série** e a escolha ainda terminava ~1,6 s depois de tudo. Mudanças de 30/11:

| O quê | Como | Decisão |
|---|---|---|
| Escolha das memórias | O envio espera no máximo 0,3 s a mais. A árvore decide antes disso e as memórias vão na mensagem; quando a IA ainda está decidindo, a mensagem sai e as memórias entram pelo gancho (`UserPromptSubmit`/`PostToolBatch`) nas chamadas seguintes do agente | D81 |
| Preparo do envio | Catálogo de memórias, catálogo de skills, projetos e outras conversas rodam **em paralelo** (era a soma; agora é a mais lenta) | D82 |
| Catálogo de skills | Quando nada mudou nas skills (assinatura do disco e do kit, poucos ms), o envio não espera a sincronização do kit (~1,7 s); ela roda em segundo plano | D83 |

**Limite conhecido:** pergunta que o agente responde sem usar nenhuma ferramenta, quando a escolha foi
para a IA, sai sem a memória (o gancho só roda de novo depois de ferramentas). **Os ganhos de tempo
ainda são previsão**: conferir no painel ("Começar a responder"; média dos 7 dias antes: 14,1 s).

### 3.6 Subagentes

A tarefa de cada subagente lançado pelo agente principal passa pela mesma árvore (IA só na dúvida) e
as memórias vão no começo do prompt dele (D82). Antes era o Sonnet lendo o acervo todo.

---

## 4. Observação e aprendizado

### 4.1 Registro de uso

`<dados do app>/agent-code-local/memoria-uso.jsonl` (`registroUso.ts`), uma linha por escolha, **sem o
texto da mensagem** (pode ter senha colada): quem decidiu (árvore ou IA), tema, degrau em que parou,
candidatas, o que a IA escolheu, o que foi enviado, tempos, **tokens reais da IA** e, quando a IA
decide, **os 19 sinais de cada candidata** (só números) — o exemplo de treino do modelo destilado.
Resumo e discordâncias: `node scripts/arvore/uso-memorias.mjs`.

### 4.2 Monitor de memórias (aba "Memórias")

Código: `src/renderer/src/monitorMemorias/`.

- **Árvore em degraus** (visão padrão, escolhida pelo usuário): de cima para baixo — mensagem,
  palavras-chave, tema (com os temas que perderam a votação), cada degrau com **todas** as memórias
  (chance de cada uma; as não escolhidas apagadas; degrau não olhado completado e apagado), decisão,
  IA (com as de "outro tema" marcadas), o que entrou no prompt. Memória = ícone de mente na **cor do
  tipo** (Regra, Correção, Preferência, Decisão, Conhecimento, Projeto, Infraestrutura, Referência) +
  **símbolo do nível** (★ observação, ⚡ fast, ● curto, ◐ médio, ○ longo); estrutura da busca com
  ícone de grafo. No topo, **quanto tempo levou para achar a memória**. Tempos sempre em segundos.
- **Grafo** (segunda visão): as memórias em volta do tema, a busca acendendo em animação.
- **Painel de tempos médios** (hoje e 7 dias): achar memória relevante, escolha das memórias, começar
  a responder, resposta completa.
- **Abrir no navegador do PC:** servidor só em 127.0.0.1 (porta sorteada), chave de 32 bytes no link
  e depois em cookie, cabeçalho Host conferido, só leitura, atualização ao vivo (`monitorWeb.ts`).
  Conferido no app instalado (D85).
- **Na conversa:** embaixo de cada mensagem, uma linha ("Achou 1 memória em < 1 seg · tema projeto-a ·
  decidiu sozinho") que abre a busca resumida (`ChatBusca.tsx`).

### 4.3 Modelo destilado (aprender com a IA) — o diferencial

O modelo de decisão foi treinado com só 81 pedidos. O plano: aprender com **as decisões da IA no uso
real** e ir assumindo os casos em que concorda com ela. Pronto: a coleta (registro com os sinais),
`scripts/arvore/registro-para-treino.mjs` (registro → exemplos) e `scripts/arvore/cascata.py --extra`
(treina com os exemplos, **mede sempre nos 81 conferidos** — portão: o modelo novo só vai ao app se
ganhar do atual). Falta: exemplos (uso diário ou rodar a IA nos 418 pedidos antigos, decisão do usuário).

---

## 5. Números medidos (referência)

Todos nos 81 pedidos reais conferidos (36 sem memória necessária, 45 com), memórias reais (78–81),
0 tokens salvo indicação.

| Medição | Resultado | Onde |
|---|---|---|
| Sonnet v3 sozinho sobre 8 candidatas | nota 84,5%, 3,3 mil tokens/pedido | P63 |
| Árvore em degraus decidindo + IA na dúvida | IA em 26/81, omissões 4/45, sem memória certo 26/36 | D72, D77 |
| Tema certo (votação das 5 primeiras) | 88,9% (etapa 0 antiga: ~41%) | D72 |
| Memória certa entre as 8 da IA (casos que vão à IA) | só tema 3/8 · tema + ligados 5/8 · **tema + 2 de fora 7/8** · acervo todo 7/8 | D84 |
| 30 candidatas em vez de 8 | pior (82,1% com 92% na IA) — descartado | P63 |
| e5 compactado (q8/q4/fp16) | gasta MAIS RAM que o fp32 — descartado | P63 |
| Reordenadores locais (mMiniLM, bge) | sem ganho, lentos — descartados | P63 |
| Preparo da busca no app | 38,7 s → 59 ms (gatilhos em disco) | D79 |
| Força entre temas | crua 0,83–0,98 (inútil) → centrada −0,31 a 0,16 | D84 |

---

## 6. Bibliotecas e cálculos

Tudo o que a árvore de decisão usa, tirado do código (01/12/2026). A ordem segue o caminho de uma
mensagem. Os números em negrito são os valores que o app usa hoje.

### 6.1 Bibliotecas

| Biblioteca (versão) | Para quê | Onde |
|---|---|---|
| **MiniSearch** 7.2.0 | Busca por palavras nas fichas e nos temas: tolera erro de digitação, prefixo e acento; nota BM25+ | `catalogo.ts` |
| **@huggingface/transformers** 3.8.1 | Roda o modelo de sentido **multilingual-e5-small** (vetores de 384 números) no próprio PC, sem internet depois de baixado | `memoryRanker.ts`, `preparar.ts` |
| **onnxruntime-node** 1.21.0 | O motor que executa o modelo de sentido (CPU, precisão fp32) | por baixo do transformers |
| **graphology** 0.26.0 | Estrutura dos dois grafos: memórias e temas | `grafo.ts` |
| **graphology-communities-louvain** 2.0.2 | Acha grupos de memórias sem tema que podem virar um tema novo | `bibliotecarioTemas.ts` |
| **graphology-layout-forceatlas2** 0.10.1 | Posição dos pontos no desenho do grafo (aba Memórias) | `monitorGrafo.ts` |
| **sigma** 4 | Desenha o grafo na tela | Monitor |
| **graphology-metrics** 2.4.2 | Instalada, mas **não** usada na árvore: o PageRank dela não aceita ponto de partida, então foi escrito um próprio | — |
| **Claude Agent SDK** (Sonnet 5.5) | A IA que decide só quando a árvore fica na dúvida | `escolhaNova.ts` |
| **scikit-learn** (Python) | Treina o modelo de decisão; roda fora do app e exporta um JSON | `scripts/arvore/cascata.py` |

O modelo de decisão (regressão logística) **não usa biblioteca no app**: são 19 pesos num JSON
(`modeloEscolha.json`) e a conta é feita direto em `escolhaModelo.ts`.

### 6.2 Preparar o texto

- **Normalizar:** minúsculas e sem acento (`NFD` e remoção dos acentos): "Fácil" = "facil".
- **Palavras vazias:** artigos, preposições e verbos de pedido ("de", "pra", "mostra", "quero"…) são
  ignorados. Termos com menos de 2 letras saem do catálogo; nas palavras-chave, menos de 3.

### 6.3 Sentido (vetores)

- **Vetor de um texto:** o e5 lê o texto e devolve 384 números. A média dos tokens (*mean pooling*) é
  normalizada para comprimento 1 (norma L2).
- **Prefixos do e5:** o texto da memória entra como `passage: …`; o pedido e os gatilhos entram como
  `query: …` (são jeitos de pedir).
- **Cosseno** (semelhança, de −1 a 1): `cos(a, b) = (a · b) / (|a| · |b|)`.
- **Relevância de uma memória para o pedido** `q`: a maior semelhança entre o pedido e o texto dela ou
  qualquer um dos gatilhos: `rel = max(cos(q, v_texto), cos(q, v_gatilho₁), …)`.
- **Perfil do tema:** a média dos vetores das memórias do tema, normalizada: `perfil = Σv / |Σv|`.

### 6.4 Busca por palavras (MiniSearch)

- **Nota BM25+** com os parâmetros padrão da biblioteca: `k = 1,2`, `b = 0,7`, `d = 0,5`. Palavra rara
  e repetida no campo pesa mais; campo longo dilui.
- **Pesos por campo:** título 2 · gatilhos 2 · termos 2 · resumo 1,5 · tema 1,5 · texto 1. Na busca
  de temas, o nome do tema pesa 3.
- **Erro de digitação:** aceita até 20% de letras diferentes (`fuzzy 0,2`), com a nota multiplicada
  por `0,45 × n / (n + distância)`. **Prefixo** ("observ" acha "observabilidade") multiplica por
  `0,375 × n / (n + 0,3 × distância)`. Termos ligados por **OU**.

### 6.5 Palavras-chave da mensagem

- **Frequência no acervo** `df(p)`: em quantas memórias a palavra aparece (título, resumo, texto,
  gatilhos, termos). `N` = total de memórias.
- **Peso pela raridade** (IDF): `peso(p) = ln((N + 1) / (df + 1))`. Palavra rara pesa mais.
- **Descarte:** palavra que o acervo não conhece e não está no catálogo de temas; e palavra que
  aparece em **mais de 25%** das memórias (`df > 0,25 · N`), porque não distingue nada.
- **Entidade:** código ("P54", "D72"), número de 4 dígitos ou mais, ou nome que só aparece com
  maiúscula no meio da frase (nunca em minúscula no acervo).
- Sem nenhuma palavra-chave na mensagem, usa os últimos 600 caracteres da conversa.

### 6.6 As 20 candidatas (RRF)

Cada memória recebe uma posição na busca por palavras (`r_lex`) e outra na busca por sentido
(`r_sem`). As posições se juntam por **Reciprocal Rank Fusion** com `k = 10`:

```
rrf(texto) = ½ · 1/(10 + r_sem) + ½ · 1/(10 + r_lex)          (sem posição na busca: 0)
nota       = (1 − w) · rrf(pedido) + w · rrf(conversa)        w = 0,75 com conversa; 0 sem
```

O `k = 10` (e não o 60 da literatura) separa mais as primeiras posições. Ficam as **20** de maior
nota, sem as que "sempre vão" e sem as aposentadas.

### 6.7 Tema

- **Votação:** as 5 primeiras candidatas votam no tema delas com pesos **5, 4, 3, 2, 1** (as do tema
  "geral" não votam). Ganha o mais votado.
- **Votação apertada:** se o 2º tema tem pelo menos **60%** dos votos do 1º, a IA também olha o 2º.
- **Palavra manda no tema** (antes da votação): só uma **entidade** da mensagem ou, no início da
  conversa, uma palavra que só existe nas memórias de **um** tema. A nota de cada tema é
  `Σ extra · peso(p) / nº de memórias com p`, com `extra = 2` para entidade e 1 para as outras, mais
  `2 · max(1, peso)` quando a palavra está no catálogo do tema. Só manda com **vitória clara**: a
  nota do 1º é pelo menos **1,5×** a do 2º.

### 6.8 Modelo de decisão (regressão logística)

**As 19 características de cada candidata**, nesta ordem:

| # | Característica | O que mede |
|---|---|---|
| 1 | `rrf` | A nota RRF (6.6) |
| 2 | `razaoRrf` | Nota ÷ nota da 1ª candidata |
| 3 | `posicao` | 1 = melhor |
| 4 | `cosPedido` | Relevância para o pedido (6.3) |
| 5 | `cosConversa` | Relevância para a conversa (0 sem conversa) |
| 6 | `gapCos` | Melhor `cosPedido` entre as candidatas − o dela |
| 7–10 | `rSemPedido`, `rLexPedido`, `rSemConversa`, `rLexConversa` | Posições (99 quando não aparece) |
| 11 | `palavrasNorm` | Nota por palavras ÷ a melhor |
| 12 | `temaDaConversa` | 1 se o tema dela é o mais comum entre as 5 mais parecidas |
| 13 | `geral` | 1 se é do tema "geral" |
| 14 | `importancia` | 1 a 5 (3 quando não declarada) |
| 15 | `idade` | Dias desde a última data conhecida (máximo 365) |
| 16 | `observacao` | 1 se é observação |
| 17 | `temConversa` | 1 se a mensagem tem conversa antes |
| 18 | `palavrasPedido` | Quantas palavras o pedido tem |
| 19 | `melhorCos` | Maior `cosPedido` entre as candidatas |

**A conta** (`escolhaModelo.ts`): cada característica é padronizada pela média `μ` e pelo desvio `σ`
do treino, multiplicada pelo peso e somada; a função logística transforma em chance de 0 a 1:

```
z      = viés + Σ peso_i · (x_i − μ_i) / σ_i
chance = 1 / (1 + e^(−z))
```

**Treino:** `StandardScaler` + `LogisticRegression(C = 0,3, class_weight = 'balanced')` do
scikit-learn, nos 81 pedidos conferidos (versão `2026-11-29-81p`, viés −1,089). Os pesos que mais
mexem na chance: `rLexConversa` −1,46 (aparecer só pelas palavras da conversa derruba), `rrf` +0,97,
`idade` −0,78, `temConversa` −0,58, `razaoRrf` +0,48, `posicao` +0,44, `temaDaConversa` +0,43,
`geral` +0,41.

**Cascata:** chance **≥ 0,8** → vai; entre **0,5 e 0,8** → dúvida; todas **abaixo de 0,5** → nenhuma.
No máximo **3** memórias vão.

### 6.9 Níveis e descida em degraus

- **Nível pela data** mais recente entre criação, modificação e último envio:
  até **1 dia** fast · até **7** curto · até **60** médio · mais que isso, ou sem data, longo.
  Observação vem do cabeçalho e não envelhece.
- **Descida:** observações + fast → curto → médio → longo → regras gerais. Em cada degrau, as **3**
  melhores candidatas daquele nível (pela ordem da 6.6) recebem a chance da 6.8. Achou alguma
  **≥ 0,8**: injeta e **para**; os degraus de baixo nem são olhados, só as regras gerais, que valem
  sempre. Sem nenhuma forte, decide a IA.
- **Contradição:** duas memórias ligadas por `contradiz` nunca vão juntas; fica a de data mais nova.
  Memória ligada por `substitui` (aposentada) nunca vai.

### 6.10 A IA na dúvida

A IA vê **8** candidatas: as melhores do tema (e do 2º tema, se a votação foi apertada) e das regras
gerais, mais as **2** melhores de fora do tema. "Nenhuma" é uma resposta válida.

### 6.11 Grafos

- **Ligação `parecida` entre memórias:** cada memória se liga às **3** mais parecidas com cosseno
  **≥ 0,875** no e5 (equivale ao 0,55 do modelo antigo, MiniLM: liga cerca de 17% dos pares).
- **Força entre temas:** o cosseno dos perfis **centrados**, isto é, cada perfil menos a média de
  todos os perfis: `força(A, B) = cos(perfil_A − m, perfil_B − m)`. Sem centrar, no e5 todo par dava
  0,83–0,98 e todo tema parecia ligado a todos; centrado, fica entre −0,31 e 0,16. Liga a partir de
  **0,05**.

### 6.12 Bibliotecário (organização em segundo plano)

- **Tema de memória solta** (regra de certeza): para cada tema, `nota = cos(v_memória, perfil_tema)`.
  Com a média `m` e o desvio `dp` (mínimo 0,01) das notas dos **outros** temas, só move quando
  `(nota₁ − m) / dp ≥ 2` **e** `(nota₁ − nota₂) / dp ≥ 1`, **e** a busca por palavras concorda
  (o 1º tema por palavras tem pelo menos 1,5× a nota do 2º e é o mesmo). O catálogo de temas que o
  usuário escreveu ganha do sentido.
- **Repetidas:** cosseno **≥ 0,93** no e5, **mesmos números** nos dois textos e **Jaccard** de
  palavras `|A ∩ B| / |A ∪ B| ≥ 0,4`. Motivo: no e5, memórias diferentes do mesmo projeto chegam a
  0,96, e uma contradição pode diferir só num número.
- **Temas que parecem o mesmo:** cosseno dos perfis **≥ 0,927**. Vira só sugestão no relatório.
- **Tema novo:** **Louvain** sobre as ligações entre memórias sem tema (peso = cosseno), com gerador
  pseudoaleatório de semente fixa (mulberry32, semente 42) para dar sempre o mesmo resultado. Grupos
  com **3 ou mais** memórias viram sugestão de tema.

### 6.13 Desenho do grafo (aba Memórias)

**ForceAtlas2**, 300 iterações, `gravity 1`, `scalingRatio 6`. Peso da ligação `parecida` 0,5 e das
outras 1. Os temas começam num círculo de raio 10.

### 6.14 Caminho antigo (fora do app hoje)

`busca.ts` e `degraus.ts` guardam a primeira versão, que os scripts de medição ainda usam:
- RRF com pesos por nível (fast 1,1 · curto 1,05 · médio 1 · longo 0,95);
- recência `0,9 + 0,1 · e^(−dias/120)`;
- importância `0,95 + 0,025 · (imp − 1)`;
- **PageRank personalizado** (α = 0,85, 30 iterações, 3 sementes) para espalhar pelo grafo;
- corte relativo 0,35 da melhor e piso de sentido 0,4.

O app não passa por esse caminho: a mensagem vai por `descida.ts` (6.5 a 6.10).

---

## 7. Arquivos principais

| Arquivo | Papel |
|---|---|
| `src/main/memoria/memorista.ts`, `memoristaPrompt.ts`, `cabecalho.ts` | Escrita |
| `src/main/memoria/orquestracao/bibliotecario*.ts`, `arvoreNiveis.ts` | Organização |
| `src/main/memoria/orquestracao/preparar.ts`, `fichas.ts`, `sentido.ts`, `catalogo.ts`, `grafo.ts` | Índice |
| `src/main/memoria/orquestracao/descida.ts` | Árvore em degraus |
| `src/main/memoria/orquestracao/escolhaModelo.ts`, `modeloEscolha.json` | Modelo de decisão |
| `src/main/memoria/orquestracao/escolhaNova.ts` | Escolha completa (árvore → IA), registro, Monitor |
| `src/main/memoria/orquestracao/registroUso.ts` | Registro de uso, painel, nível pelo uso |
| `src/main/memoria/orquestracao/monitor*.ts` | Monitor (histórico, grafo, navegador) |
| `src/main/memory/memoryRuntime.ts` | Banco das memórias (adoção dos arquivos no servidor) |
| `src/main/agentSession.ts` | Envio: preparo em paralelo, espera de 0,3 s, gancho, subagentes |
| `src/main/skills/sessionSkillCatalog.ts` | Catálogo de skills sem espera |
| `src/renderer/src/monitorMemorias/`, `components/ChatBusca.tsx` | Telas |
| `scripts/arvore/` | Medições e treino (exportar-escolha, cascata.py, medir-descida, registro-para-treino, uso-memorias) |

---

## 8. O que mudou em relação ao desenho original e ao plano de 28/11

| Desenho / plano | Hoje | Por quê |
|---|---|---|
| D30/D36: tema → níveis em degraus | **Feito assim** (D72) | Uma 1ª tentativa (27/11, D56) testou "subtemas por Louvain", que não é a árvore do usuário, e concluiu errado que descer não funcionava; corrigido em 29/11 |
| D30: IA por nível (Haiku → Sonnet → Opus) | Um modelo só (Sonnet) na dúvida | Aprovado em 28/11 (seção 8.1 do plano): três modelos seriam três calibrações e três custos |
| D36 etapa 1: observações e fast entram direto | Olhados **primeiro**, com a mesma régua de chance | Mandar direto encheu o prompt nos testes; e o memorista só começou a marcar observações em 30/11 |
| D36 etapa 4: temas ligados com peso menor | Força recalculada (centrada); não usada na escolha | Os temas do usuário são quase independentes; incluir ligados não ajudou (5 de 8 × 7 de 8) |
| D78: IA só no tema | Tema + 2 de fora | Só o tema perdia a memória certa em metade dos casos difíceis (D84) |
| Plano P63: 30 candidatas, e5 compactado, reordenador | Descartados | Medidos e piores (seção 5) |
| PageRank sobre o grafo de memórias | Desligado | Repete o sentido (D60); volta quando houver ligações pelo uso (P42) |

---

## 9. Pendências

Em ordem de prioridade, com o detalhe de cada uma, no [`CHECKLIST.md`](CHECKLIST.md).
Resumo: conferir no uso real os ganhos de velocidade (previsões ainda não medidas no app); ações demais
por pedido do agente (P30); ligações do grafo pelo uso (P42); importância pelo uso e resumo do longo
prazo (P66, P67); decisão sobre os exemplos do modelo destilado; remarcar observações antigas; versão
do Windows; senha do Neon; régua única de medição.
