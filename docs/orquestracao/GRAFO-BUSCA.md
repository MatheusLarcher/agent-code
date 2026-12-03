# Grafo, decisão e busca de memórias (estrutura definida pelo Erick em 26/11/2026 — D30)

Substitui o rascunho anterior deste arquivo. Base: D6, D9, D10, D25–D29 do `REGISTRO.md` e
`REGRAS-MEMORIA.md`. Bibliotecas: D14 (graphology, Louvain, MiniSearch, transformers.js) e
D29 (LangChain.js).

## 1. A árvore (estrutura definida pelo Erick)

```
TEMA  (o bibliotecário delimita o tema da conversa e do grafo → elimina o que não é do tema)
├── fast/           memórias do nível fast
├── curto-prazo/    memórias de curto prazo
├── medio-prazo/    memórias de médio prazo
├── longo-prazo/    memórias de longo prazo
└── observacoes/    particularidades importantes e específicas demais do tema
```

1. **Tema:** o bibliotecário delimita o tema da conversa e o tema de cada grafo. A busca começa
   pelo tema certo e descarta o resto do acervo.
2. **Hierarquia dentro do tema:** níveis fast, curto, médio e longo prazo, mais
   **observações** (particularidades do tema). **Cada um tem o seu arquivo.**
3. **IA, só se ainda for necessária para escolher** (D6 continua: primeiro o algoritmo):
   - **Haiku** acessa **observações e fast**;
   - **Sonnet** acessa **curto e médio**;
   - **Opus** acessa **médio e longo**. (médio nos dois de propósito — D35)
   - **Observações não envelhecem** (D35): só saem se substituídas ou aposentadas.
4. **Dentro de cada arquivo**, as memórias ficam **listadas por data de modificação**.
5. **Catálogo de memórias** para facilitar a busca, com: **data de criação, data de
   modificação, contexto, tema** (e o ID).
6. **Temas correlacionados:** há uma estrutura/catálogo próprio de ligação entre temas.
7. **Toda memória tem ID interno.**

## 2. O grafo sobre a árvore (vértices e arestas — a detalhar com as bibliotecas)

Vértices e arestas precisam se conectar à árvore. Primeira proposta, a validar com o Erick:

| Vértice | Corresponde a |
|---|---|
| tema | um tema da árvore |
| nível | um arquivo de nível (fast/curto/médio/longo) ou de observações de um tema |
| memória | uma memória, pelo ID |

| Aresta | Entre |
|---|---|
| tema ↔ tema | temas correlacionados (o catálogo de correlação, item 6) |
| tema → nível → memória | a hierarquia (pertence) |
| memória ↔ memória | relacionada / contradiz / substitui (memorista) e parecida / usadas juntas (bibliotecário) |

Bibliotecas: **graphology** guarda vértices e arestas; **graphology-communities-louvain** ajuda o
bibliotecário a sugerir temas e correlações; **graphology-metrics** (PageRank) espalha a busca
pelas arestas; **MiniSearch** indexa o catálogo (datas, contexto, tema); **transformers.js** dá
o sentido local; **LangChain.js** nas **tarefas do bibliotecário** — cruzamento e análise das memórias (parecidas, repetidas, correlação entre temas, peso do tempo), fora da conversa (D31).

## 2b. Três camadas e o tema da conversa (D32)

1. **Grafo de temas:** ponto = tema; ligação = correlação com força (é o catálogo de correlação).
   O bibliotecário cria com LangChain (cruzamento) + Louvain (sugere temas novos/fusões).
2. **Árvore fixa dentro do tema:** fast | curto | médio | longo | observações → memórias (ID, por
   data de modificação). Só "pertence a".
3. **Grafo de memórias:** contradiz / substitui / relacionada (memorista), parecida e usadas juntas
   (bibliotecário); PageRank espalha a partir do que foi achado.

**Catálogo** (MiniSearch): ficha por memória (ID, tema, nível, criação, modificação, contexto) — a
porta de entrada da busca. **Contexto (D34)** = de onde a memória veio: conversa, projeto e o que estava sendo feito.

**Tema da conversa:** temas são **genéricos, por projeto/assunto** (apura, plataforma, opti…). O
tema é descoberto no começo da conversa e **a conversa emenda nele**; só troca quando o assunto
muda claramente.

**Memórias gerais (D33):** ficam num tema `geral`, que entra só pelo grafo de temas (ligação forte com o tema da conversa). As marcadas `sempre` seguem indo em toda conversa.

**Mensagem:** tema (catálogo; correlacionados fortes como 2ª opção) → observações + fast sempre,
curto/médio/longo pelo catálogo filtrado pelo tema → espalha no grafo de memórias → decide →
IA por nível só se ainda faltar.

## 2c. Caminho de uma mensagem (aprovado — D36)

| Etapa | O que faz | Biblioteca |
|---|---|---|
| 0. Tema | Compara o pedido com o perfil de cada tema; mantém o tema, troca só com folga clara | MiniSearch + transformers.js |
| 1. Direto | `sempre` + observações + fast do tema entram sem ordenar | — |
| 2. Busca no tema | Acervo todo, com vantagem ao tema (×1,25) e aos ligados (×1,1), piso de sentido 0,55, corte relativo 0,75 (D47); palavras + gatilhos (D48) (tolera erro) + sentido, juntados por RRF; peso curto > médio > longo; recência pela data de modificação | MiniSearch + transformers.js |
| 3. Espalhar | PageRank personalizado a partir das melhores, pelas ligações | graphology |
| 4. Temas ligados | Tema geral / correlacionados fortes, com peso menor | grafo de temas |
| 5. Decisão | Até 8, corte relativo à melhor nota; contradiz em par; substitui só a vigente; resto pela ferramenta | — |
| 6. IA (só se insegura) | Degraus: Haiku (obs + fast) → Sonnet (curto + médio) → Opus (médio + longo); para no primeiro que resolve | caminho do app |

O algoritmo olha todos os níveis de uma vez (milissegundos); a regra de parar vale para a IA.

## 2d. Catálogos (aprovado — D37)

**Ficha da memória:** ID interno fixo · tema · nível (fast/curto/médio/longo/observação) · título e
gancho · contexto (conversa + projeto + o que se fazia) · criação · modificação · último uso ·
vezes usada · versão · situação (ativa/aposentada) · sempre.

**Ficha do tema:** nome · 1 linha · palavras características · perfil de sentido (média das memórias).

**Ligação entre temas:** tema A · tema B · força (0–1) · motivo (parecidas / usados juntos /
definido pelo usuário) · quem criou · quando.

**Onde:** banco = fonte da verdade (com versões, D25). Arquivos de nível gerados do banco, em ordem
de modificação. Índice MiniSearch + grafo montados na memória do app, refeitos a cada passada do
bibliotecário.

## 3. Em aberto (próximas conversas)

- Como vértices e arestas se conectam em detalhe, biblioteca por biblioteca.
