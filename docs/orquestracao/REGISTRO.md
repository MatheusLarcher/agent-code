# Orquestração de contexto e memórias — registro

Tudo o que foi decidido, proposto e deixado em aberto, em ordem. Nada sai daqui sem ser marcado como feito
ou descartado (com o motivo). Substitui a proposta original do `docs/adr/0002-orquestrador-de-contexto.md`.

Levantamento do banco e passo a passo da nuvem: `docs/orquestracao/BANCO.md`.

---

## 1. O problema (25/11/2026)

- Contexto, skills, ferramentas e memórias deixam o agente **lento** e **caro**; as memórias entram sem controle.
- **Prioridade escolhida pelo Erick:** lentidão da **tarefa inteira** (não só a 1ª resposta).
- De onde vem o tempo de uma tarefa: número de idas ao modelo × tempo de cada ida (que cresce com o contexto).
  Pior pedido real (Windows): 39 idas, 5,7 milhões de tokens, contexto até 406 mil, 4 minutos.

## 2. Decisões

| # | Data | Decisão | Motivo |
|---|---|---|---|
| D1 | 25/11 | ADR-0002 **não aprovado como estava** | Premissas não medidas: (a) ligar ferramenta no meio refaz o cache — provavelmente não, porque as ferramentas do MCP já entram escondidas e são buscadas com ToolSearch; (b) de onde vêm os ~47 mil tokens fixos; (c) a fase "registro de uso" duplicava dados que o banco já tem |
| D2 | 25/11 | **Método de cientista de dados:** medir antes, uma mudança por vez, bateria com 3+ repetições, só fica o que ganhar acima da variação | Erick: "como um cientista de dados faria?" |
| D3 | 25/11 | Métrica principal: **tempo da tarefa inteira**. Proteções: **nota da bateria** e **tokens** não podem piorar | Prioridade do Erick |
| D4 | 25/11 | **Divisão de trabalho (ideia A)** aprovada como direção: Opus decide e revisa; ajudantes rápidos (Sonnet/Haiku) fazem o braçal e devolvem só o resumo. Entra aos poucos, começando por busca/leitura de código e rodar testes, cada passo validado na bateria | Maior ganho de velocidade; risco de qualidade medido |
| D5 | 25/11 | **Contrato de dados agora, modelo de ML depois** | Não há volume para treinar (≈56 pedidos no Windows, quase nada no Mac). O que dá para fazer hoje é definir e gravar os parâmetros que o ML vai usar |
| D6 | 25/11 | Seleção de memórias **sem IA generativa** no caminho da mensagem: busca por palavras (BM25) + semelhança (embeddings) + recência + nível | Milissegundos em vez de segundos; o Sonnet atual é a base de comparação |
| D7 | 25/11 | **Python fora do app** (analisar, treinar) e **TypeScript dentro do app** (rodar, via ONNX/transformers.js que já estão instalados). **Sem Rust por enquanto** | A lentidão está na espera pela API, não em cálculo local. Rust fica como exploração futura com alvo medido (motor de busca do grafo via `napi-rs`, se as memórias passarem de dezenas de milhares) |
| D8 | 25/11 | Datas nas ligações: **por memória** (`created_at`, `updated_at` já existem + `last_used_at` novo), não por linha. Histórico de versões pelo `revision`/`supersedes_id` | Por linha exigiria rastrear cada edição de texto. **Confirmar com o Erick** se o histórico por versão basta |
| D9 | 25/11 | **Níveis de memória** `fast` / `curto` / `médio` / `longo`, calculados **por regra** (data + uso), **sem um modelo por nível** | Um modelo por nível = mais chamadas por mensagem = mais lento e caro. As IAs trabalham fora da conversa |
| D10 | 25/11 | **Busca que atravessa níveis:** a busca automática olha todos os níveis (nível só muda a prioridade); quando falta contexto, **o próprio agente da conversa** pede outro nível por uma ferramenta "buscar memória" | Nenhuma chamada extra à IA no caso normal |
| D11 | 25/11 | **Bibliotecário** = agente **novo**, responsável por níveis e hierarquias; **memorista e bibliotecário conferem o trabalho um do outro** | Pedido do Erick. Custo a controlar: a conferência roda nas passadas do dia, não a cada mensagem |
| D12 | 25/11 | **Passadas durante o dia** (consolidar, mudar de nível, juntar repetidas, aposentar velhas, resumir o longo prazo) | Já existe um curador diário (`src/main/memoryCurator.ts`, a cada 24 h): evoluir, não duplicar |
| D13 | 25/11 | **Pré-carregamento** por probabilidade de transição entre temas ("depois de A vem B"), contada no histórico. Pré-carregar = **deixar pronto no app**, só vai ao modelo quando a próxima mensagem confirma o tema | Enviar "por garantia" custa tokens em toda mensagem |
| D14 | 25/11 | Bibliotecas: no app **graphology** (grafo, PageRank), **MiniSearch** (palavras), **transformers.js** (semelhança, já instalado); em Python, depois, **networkx**, **leidenalg**, **scikit-learn**, **LightGBM** (inclusive LambdaRank para ordenar), exportando por **skl2onnx/onnxmltools** | Erick aprovou |
| D15 | 25/11 | **Nada depende de pgvector** | O Postgres local do app não tem a extensão; o Neon tem |
| D16 | 25/11 | **Banco na nuvem: Neon**, pela troca que o app já tem (`cloudTool.ts`). Sem script manual de população; `scripts/banco/conferir-nuvem.mjs` confere | A troca já cria o banco, migra, faz backup, copia e confere |
| D17 | 25/11 | Login com Google/Microsoft para guardar no Drive/OneDrive: **adiado** | O banco na nuvem resolve "não perder contexto entre Mac e Windows". Drive exige revisão do Google, trata conflito entre PCs e precisa criptografar memórias com dados sensíveis. Volta só se a nuvem não bastar |

## 3. Desenho atual (aprovado em partes, spec ainda não escrita)

1. **Contrato de dados:** tempo de cada ida ao modelo e de cada ferramenta; uso de cada memória (`memory_usage`), `last_used_at`, `use_count`. Campos em `BANCO.md`.
2. **Arquivo de regras da memória:** como a IA (memorista) parametriza cada memória ao gravar — nível, tema, ligações. Bibliotecário segue o mesmo arquivo.
3. **Memorista + bibliotecário** com conferência mútua nas passadas do dia.
4. **Níveis por regra** + **busca rápida** ponderada por recência e nível + ferramenta "buscar memória".
5. **Grafo** (memória = ponto; ligações por semelhança, co-uso, projeto, substituição) e **hierarquia** (tema → subtema → memória), com busca que desce só pelos ramos certos.
6. **Pré-carregamento** pelos vizinhos prováveis.
7. **Medir** contra o Sonnet atual na bateria (3 repetições) antes de trocar.
8. **Depois, com volume:** modelos treinados em Python (árvore de decisão para "entra ou não", LambdaRank para ordenar) rodando via ONNX.

Cuidado registrado: com as **14–17 memórias** de hoje, hierarquia não ganha de busca simples. Ela compensa a partir de centenas.

## 4. Pendências

| # | O quê | Quando | Situação |
|---|---|---|---|
| P1 | Criar o banco no Neon e ligar a nuvem no Mac ("manter este PC"); rodar `conferir-nuvem.mjs` | 25/11 (Erick) | Aberto |
| P2 | No Windows, ligar a mesma nuvem escolhendo **"manter a nuvem"** | 26/11 | Aberto |
| P3 | Conferir na 1ª vez: Neon deixa criar o banco `agent-code`? Sem internet, o que acontece? Latência de gravação | 26/11 | Aberto |
| P4 | Usar o app no Mac para juntar dados reais | a partir de 25/11 | Aberto |
| P5 | Conversa longa sobre a **busca de memórias** e a divisão memorista × bibliotecário (Erick pediu) | antes da spec | Aberto |
| P6 | Aprofundar o **memorista atual** (o que grava, quando, quanto custa) — Erick ainda não conhece | antes da spec | Aberto |
| P7 | Confirmar D8 (datas por memória + histórico por versão) | antes da spec | Aberto |
| P8 | Escrever a spec (`docs/superpowers/specs/2026-11-2x-orquestracao-design.md`) e revisar com o Erick | depois de P5–P7 | Aberto |
| P9 | Medições que faltam: quebra dos ~47 mil tokens fixos por bloco; ligar o rea no meio e ver se o cache é refeito | antes de mexer no contexto | Aberto |
| P10 | Levar à versão Windows os enxugamentos feitos no Mac | 26/11 | Aberto (já estava no `MEMORIA-E-PENDENCIAS.md`) |
| P11 | `.dmg` leva as skills pessoais do Mac (`.seed-skills`, 13). Não compartilhar sem tirar | sempre | Aviso |
| P12 | Login Google/Microsoft (D17) | só se a nuvem não bastar | Adiado |
| P13 | Rust: motor de busca do grafo (D7) | só com gargalo medido | Adiado |

## 5. O que já existe e não pode quebrar

- `memory_propose` é o único caminho de gravar memória (arquivo + índice + tabela). Bibliotecário usa o mesmo.
- Cofre: segredos viram `{{secret:nome}}`; nada da orquestração pode copiar valores do cofre para grafo, índice ou logs.
- `context_turn.memories_json` guarda quais memórias entraram em cada turno: é a fonte do backfill.
- Curador diário (`memoryCurator.ts`), escolha de memórias por mensagem (`memorySelectionHaiku.ts`, hoje com Sonnet 5.5) e gate do TypeSafe (`typesafe/memoryGate.ts`).
- O orçamento do `resources/agent.md` está no limite (sobram ~70 bytes): regra nova exige enxugar outra.
