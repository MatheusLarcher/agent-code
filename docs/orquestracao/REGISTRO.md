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
| D18 | 25/11 | **Cofre antes da nuvem no Windows.** Hoje o espelho do cofre (`vaultMirror.ts`) grava no banco a chave junto dos segredos cifrados; na nuvem, quem acessa o Neon abre tudo. Proposta: chave derivada de uma **frase-senha do usuário** (Argon2id, libsodium), guardada em cada PC pelo `safeStorage` (Chaveiro/DPAPI); no banco só o cifrado | Achado ao revisar o cofre. Mac está com cofre vazio, então o Mac pode ligar a nuvem já |
| D19 | 25/11 | **Local × nuvem:** nuvem como banco principal; local como rede de segurança (backup diário da nuvem para o disco + diário de gravação nas quedas, os dois já existem). **Sem** sincronização dos dois bancos inteiros nos dois sentidos | O Agent Code não funciona sem internet (o modelo é online), então réplica local completa ganha pouco. Sincronizar dois bancos vivos gera conflito; se um dia precisar trabalhar offline de verdade, avaliar PowerSync ou ElectricSQL (semanas de trabalho). **Confirmado pelo Erick em 25/11** depois de ver que os dois já se comunicam (backup diário + diário de gravação) |
| D20 | 25/11 | TLS da nuvem em `verify-full`, não `require` | `require` cifra, mas não confere se o servidor é mesmo o Neon |
| D21 | 25/11 | Segurança, bibliotecas propostas: **libsodium** (`sodium-native`: Argon2id + XChaCha20-Poly1305) para o cofre; **secretlint** (Node) ou **detect-secrets** (Python) para barrar senha/token em texto puro em memórias antes de gravar; `npm audit`/Snyk nas dependências | Pedido do Erick: "melhorar com bibliotecas de cybersecurity". Proposta, não aprovada |
| D23 | 26/11 | **Memorista consolida, não duplica.** Antes de criar, procura o grupo do assunto e atualiza a memória existente (datas de criação/atualização, D8). Repetição e contradição no acervo são falha de gravação, não do seletor. Na avaliação: repetidas = um conceito (trazer qualquer uma vale); contradições entram as duas (o seletor deve trazer o conflito) | Erick, ao validar o gabarito do ambiente controlado (acervo de teste com 592 memórias, várias repetidas e contraditórias) |
| D24 | 26/11 | **Linha de base fixa para os algoritmos:** seletor de hoje (Sonnet) no ambiente controlado = nota 93%, ~60 mil tokens de entrada por mensagem, 4,9 s, 30% de estabilidade (seção 4c). Todo algoritmo novo é comparado contra esses números, com tokens como métrica principal de custo | Erick: "esses 60k de tokens vão servir como parâmetro para analisarmos após os algoritmos estarem funcionando" |
| D22 | 25/11 | Pesquisa dos algoritmos de busca de memória: ler os trabalhos que já fazem o que foi desenhado (ver seção 6) antes de escrever a spec | Pedido do Erick: "ver essas pesquisas dos algoritmos de busca" |
| D25 | 26/11 | **Histórico completo por versão** (confirma D8): cada alteração de memória vira uma versão nova com data e autor (memorista, bibliotecário, usuário); dá para ver o que mudou e voltar atrás. Hoje só existem `created_at`, `updated_at` e `revision`, e o texto antigo é sobrescrito | Erick, P7. Custo: só espaço no banco, zero token |
| D26 | 26/11 | **Memorista grava, bibliotecário organiza.** Antes de gravar, a busca local sem IA entrega ao memorista as ~10 memórias mais parecidas (hoje ele só vê 40 de 592, causa das repetidas) e ele complementa ou cria. O bibliotecário, **de 1 em 1 hora** (D28), monta níveis, grupos e ligações e confere o que o memorista gravou. Os dois ficam fora do caminho da mensagem | Erick, P5 |
| D27 | 26/11 | **Busca por mensagem: poucas automáticas + ferramenta.** Entram 3–5 memórias com nota alta e a lista de grupos; o agente usa `buscar memória` quando faltar algo. **A estudar e medir** (corte, quantidade, grupos) contra D24 antes de fechar | Erick, P5: "opção 1, mas vamos estudar mais isso" |
| D28 | 26/11 | **Bibliotecário de 1 em 1 hora** (não 1×/dia). **Níveis:** por regra no início (D9); num segundo momento o bibliotecário faz a esquematização (níveis, temas, subtemas), fora da conversa, com a regra como conferência. Detalhe em `REGRAS-MEMORIA.md` | Erick, revisão do rascunho das regras |
| D29 | 26/11 | **LangChain.js como dependência do seletor de memórias** (pacotes `langchain`/`@langchain/core`/`@langchain/community` 1.x): busca combinada (RRF), MMR, peso do tempo (TimeWeighted), ParentDocument. Embeddings seguem locais (transformers.js). Só as partes **sem IA** (D6 continua: nada de MultiQuery/compressão por LLM). Medir contra D24 antes de entrar no app. Complementa D14 | Erick: "como dependência no seletor" (o agente tinha recomendado só copiar as receitas) |
| D30 | 26/11 | **Estrutura da árvore de memórias (Erick):** (1) **tema** delimitado pelo bibliotecário, que corta o que não é do tema; (2) dentro do tema, **um arquivo por nível** — fast, curto, médio, longo — e um de **observações** (particularidades do tema); (3) se ainda precisar de IA para escolher: **Haiku** em observações+fast, **Sonnet** em curto+médio, **Opus** em médio+longo; (4) dentro de cada arquivo, memórias **por data de modificação**; (5) **catálogo** com criação, modificação, contexto e tema; (6) catálogo/estrutura de **correlação entre temas**; (7) **ID interno** por memória. Vértices e arestas do grafo se conectam a essa árvore, com as bibliotecas de D14/D29. Detalhe em `GRAFO-BUSCA.md` | Erick, ao ajustar o desenho do grafo |
| D31 | 26/11 | **Onde entra o LangChain.js (ajusta D29):** dependência nas **tarefas do bibliotecário** (fora da conversa, de hora em hora) — cruzamento e análise das memórias: achar parecidas/repetidas (busca combinada palavras + sentido local), sugerir ligações e correlações entre temas, peso do tempo para os níveis. **Não** entra no caminho da mensagem nem faz as chamadas de IA (o app usa o Claude pelo login, sem chave de API; IA continua pelo caminho do app). Grafo segue com graphology/Louvain; catálogo com MiniSearch/banco | Erick: "se ele ajuda a encontrar as palavras, pode ser usado nas tarefas do bibliotecário para cruzamento e análise" |
| D32 | 26/11 | **Grafo em 3 camadas + tema da conversa.** (1) grafo de **temas** (ponto = tema; ligação = correlação com força — é o catálogo de correlação; bibliotecário cria com LangChain + Louvain); (2) **árvore fixa** dentro do tema (5 arquivos → memórias por ID e data de modificação); (3) grafo de **memórias** (contradiz/substitui/relacionada do memorista; parecida e usadas juntas do bibliotecário; PageRank espalha). Catálogo (MiniSearch) é a porta de entrada. **Tema = genérico, nível de projeto/assunto** (ex.: apura, plataforma, opti). Na conversa, o tema é descoberto no começo e **a conversa emenda nele**; só troca quando o assunto muda claramente | Erick: "geralmente se eu tô falando de um assunto, eu devo emendar o restante nele. E é um tema genérico… apura, plataforma, opti" |
| D33 | 26/11 | **Memórias gerais** (valem para tudo, não são de um projeto: idioma, custo em tokens, regras de visual) ficam num **tema geral** que entra **só pelo grafo de temas**, quando estiver ligado forte ao tema da conversa — não vai sempre. Ponto de atenção: memórias marcadas `sempre` (já vão em toda conversa hoje) continuam como estão até decisão contrária | Erick: "só pelo grafo de temas" |
| D34 | 26/11 | **"Contexto" no catálogo = de onde a memória veio:** a conversa e o projeto em que nasceu, mais o que estava sendo feito (ex.: "otimizando uma tela lenta do projeto X"). O banco já guarda `origin_conversation_id`/`origin_message_id`; falta o projeto e a frase do que se fazia | Erick, ao definir o catálogo |
| D35 | 26/11 | **Observações não envelhecem:** ficam sempre no arquivo de observações do tema; só saem se substituídas ou aposentadas pelo bibliotecário. **Médio prazo de propósito em dois modelos:** Sonnet (curto + médio) e Opus (médio + longo), para o Opus ter mais contexto quando chamado | Erick |
| D36 | 26/11 | **Caminho da mensagem aprovado:** (0) tema — MiniSearch + sentido sobre o perfil dos temas; mantém, troca só com folga clara; (1) entram direto `sempre`, observações e fast do tema; (2) busca no tema (curto/médio/longo) pelo catálogo filtrado: MiniSearch (palavras, tolera erro) + transformers.js (sentido), juntados por RRF, peso curto > médio > longo e recência por data de modificação; (3) espalhar no grafo de memórias (PageRank personalizado, graphology); (4) temas ligados fortes (incl. geral) com peso menor; (5) decisão: até 8, corte relativo à melhor nota, contradiz em par, substitui só a vigente, resto pela ferramenta buscar memória; (6) IA só se a busca estiver insegura (confiança baixa), em degraus Haiku → Sonnet → Opus, parando no primeiro que resolver. O algoritmo olha todos os níveis de uma vez (ms); "parar" vale para a IA | Erick: "Aprovado" |
| D37 | 26/11 | **Catálogos aprovados.** Ficha da memória: ID interno fixo, tema, nível (fast/curto/médio/longo/observação), título e gancho, contexto (D34), criação, modificação, último uso, vezes usada, versão, situação (ativa/aposentada), sempre. Ficha do tema: nome, 1 linha, palavras características, perfil de sentido (média das memórias). Ligação entre temas: tema A, tema B, força 0–1, motivo (parecidas / usados juntos / definido pelo usuário), quem criou, quando. **Banco = fonte da verdade** (com versões, D25); **arquivos de nível gerados do banco** em ordem de modificação; índice MiniSearch + grafo montados na memória do app e refeitos a cada passada do bibliotecário | Erick: "Aprovado" |
| D38 | 26/11 | **Importância 1–5 por memória:** o memorista dá a nota ao gravar (correção e decisão valem mais que detalhe); o bibliotecário ajusta depois pelo uso. Entra na nota da busca junto com relevância e data (como no Generative Agents). Entra na ficha do catálogo (D37). O **resumo do longo prazo** pelo bibliotecário (D12, RAPTOR) segue previsto | Erick, ao revisar o desenho contra as pesquisas da seção 6 |
| D39 | 26/11 | **Visualizador dos grafos:** primeiro uma **página separada** (abre no navegador, fora do app) mostrando o grafo das 592 memórias do ambiente de teste; vira tela do app depois que a estrutura estiver certa. Biblioteca: **Sigma.js** (mesma família do graphology) | Erick: "construir um frontend de visualização dos grafos" |
| D40 | 26/11 | **Conferência das bibliotecas:** no desenho atual entram graphology, graphology-metrics (PageRank), Louvain, MiniSearch, transformers.js (já instalado) e LangChain.js (bibliotecário). As de Python de D14 (networkx, leidenalg, scikit-learn, LightGBM, skl2onnx) ficam para a **peça 8** (aprender com o uso, com volume) — não foram esquecidas | Erick pediu para reler as especificações e verificar |
| D41 | 26/11 | **Meta dupla de acerto** (ajusta §1 da spec): busca sem IA com alvo inicial **≥ 75%**; com os degraus de IA (só quando a busca fica insegura) **≥ 90%**, gastando em média **≤ 15 mil tokens** por mensagem (hoje ~60 mil) | O melhor sem IA até agora é 63%; ≥ 90% sem IA travaria a entrega |
| D42 | 26/11 | **Data da memória vem do banco** (criação, modificação, último uso); a data escrita no texto só vale como reserva quando o banco não tem (acervo de teste) | No visualizador, 509 de 592 caíram em longo por falta de data no texto |
| D43 | 26/11 | **O memorista grava no cabeçalho de cada memória a data de criação, a de modificação e o tema**, para o bibliotecário harmonizar sem adivinhar pela pasta. Os **arquivos `.md` seguem sendo a memória** (com cabeçalho completo) e o banco guarda uma cópia desses campos para a busca; arquivos por nível são uma visão gerada, sem substituir os atuais (resolve o ponto 3 da revisão) | Erick: "o memorista precisa passar a gravar datas e colocar o tema da memória para que seja mais fácil harmonizar" |
| D44 | 26/11 | **Modelo de sentido (transformers.js) medido antes de entrar:** RAM e tempo da 1ª carga no Mac de 8 GB; se pesar, carrega só quando a 1ª busca precisar | Mac com 8 GB e uso alto de memória |
| D45 | 26/11 | **Regra explícita + teste:** nenhum valor do cofre no índice de busca, no grafo, nos arquivos gerados, no visualizador ou nos logs; um teste falha se aparecer | A spec nova não repetia a regra do REGISTRO §5 |
| D46 | 26/11 | **Plano de volta:** a busca nova fica atrás de uma opção em Configurações; se der erro ou passar de **1 s**, aquela mensagem usa o seletor de hoje (Sonnet), sem travar | Entrega sem risco para o uso diário |
| D47 | 26/11 | **Aprovado pelo Erick em 27/11: tema como peso, não como filtro** na etapa 2 (ajusta D36). Procurar no acervo todo e dar vantagem ao tema (×1,25) e aos ligados (×1,1), com piso de sentido 0,55 e corte relativo 0,75 | Acervo caótico (§4d): filtro 32–42%, peso 49% nos dois acervos; o filtro zerava pedidos com dois assuntos e regras gerais |
| D48 | 27/11 | **Aprovado pelo Erick em 27/11 (inclui o bibliotecário completar as memórias antigas): layout novo das memórias** — o memorista grava no cabeçalho `tema`, `gatilhos` (3–6 jeitos de o usuário pedir, com as palavras dele) e `termos`, além das datas (D43). A busca usa os gatilhos para escolher candidatas; a IA de retaguarda decide na dúvida | Pedidos reais (§4e): retaguarda 75% → 79%, achou quando precisava 62% → 70%, mesmos 3,2 mil tokens, 2,8 s |
| D49 | 27/11 | **Memória completa sempre guardada, lida sob demanda (ajusta D48).** O cabeçalho (tema, gatilhos, termos, datas) serve para achar; o corpo completo da memória continua inteiro no arquivo, nunca resumido nem cortado pelo layout novo. A busca e a IA de retaguarda podem decidir só pelo cabeçalho; quando o agente precisar do detalhe, lê a memória completa (ferramenta buscar memória, D10) | Erick: "precisamos de um campo completo da memória. Ele pode até não ler de início se for conveniente e, caso seja necessário, ler aí sim a documentação da memória" |
| D50 | 27/11 | **Memorista e bibliotecário construídos (decisões de implementação).** (1) Ligações (`contradiz`, `relacionadas`, `substitui`) ficam no **cabeçalho do arquivo**, não numa tabela nova: o arquivo já é a memória (D43) e a busca lê de lá. (2) **Histórico por versão (D25)** já existe na tabela de propostas (cada versão aplicada guarda corpo, autor e data); a tabela `memory_versions` fica para quando houver tela de "voltar atrás". (3) Parecidas do memorista **só por palavras** (MiniSearch): ms e zero RAM; o sentido local entra no bibliotecário, que roda fora da conversa. (4) Bibliotecário com **agenda própria** de 1 h (não reaproveita o curador diário, que só roda fora da cópia de teste e faz outra coisa). (5) Começa em **simulação** (relatório em `<dados do app>/bibliotecario/ultima-passada.md`); "Organizar de verdade" em Configurações. (6) Repetida = mesmo tema e sentido ≥ 0,95; a mais nova fica, absorve o texto da outra e a outra é aposentada (nunca apagada). (7) IA: um lote de até 10 memórias por passada, resposta conferida por código; LangChain.js **não entrou** (D31): o que ele faria (parecidas) o sentido local + grafo já fazem | Erick: "deixar o memorista e o bibliotecário prontos" |
| D51 | 27/11 | **DESCARTADO em 27/11 (código desfeito, nada publicado).** Motivo: o Erick queria só "clicar e entrar com Google", mas qualquer login Google exige registrar o app no Google Cloud (ID do cliente) — pelo usuário ou pelo dono, embutido no build; nenhum dos dois serviu. D17 volta a valer (adiado). Proposta que tinha sido feita: **login com Google só para skills.** Escopos `openid email` + `drive.appdata` (pasta oculta do app: ele só vê o que gravou, o que dispensa a revisão pesada do Google). Botões explícitos "Enviar minhas skills" / "Trazer skills" (pacote único em `skills-bundle.json`); trazer nunca sobrescreve skill existente; atalhos do app ficam de fora. Cliente OAuth é do usuário (colado em Configurações › Dados), cliente e tokens cifrados pelo `safeStorage`. Memórias **continuam fora** (vão pelo Neon; conflito entre PCs e cifragem seguem os motivos de D17). Código: `src/main/google/` | Erick: "o que for interessante e rápido" |
| D52 | 27/11 | **A busca nova de memórias (grafo + IA de retaguarda) NÃO está boa ainda e não entra no app** até passar nas validações. Continuar validando: acervo de 592 (§4g: 56%/61%), pedidos reais do Mac (§4e: 79%), caso do Yann (P45: retaguarda ficou com 0 e perdeu as úteis). Até lá o app segue com a escolha de hoje (Sonnet), que neste caso acertou. Critério para entrar continua D41 (≥ 90% com IA, ≥ 75% sem IA) medido em mais de um acervo | Erick: "precisamos ainda dar continuidade às validações do novo modelo de busca. Não está bom ainda" |
| D53 | 27/11 | **Importação do Agent Code original para a Homol** (manual e automática, 30 min): leitura por cópia do banco (só-leitura), conversas novas entram, atualização só se intocada na Homol (revisão), memórias usadas (`context_turn.memories_json`) vêm junto sem duplicar; a separação por tema fica com o bibliotecário. Homol com atualização só manual (feed privado = 404). Fumaça no banco real: 8 conversas, 99 de 100 memórias já existiam, 0 duplicadas | Erick: "importação automática… analisar as memórias referenciadas e fazer a separação" |
| D54 | 27/11 | **Validar a base antes da árvore de decisão.** O código da árvore existe (`orquestracao/arvore.ts`, `scripts/arvore/`, commit `7ac03250`), mas NÃO foi treinado nem validado: os acervos com gabarito do Windows (592, caótico) estão no formato antigo (sem gatilhos, tema, datas, importância), e treinar neles ensinaria a árvore a ignorar justamente o que o memorista/bibliotecário novos gravam. Ordem: (1) ligar o bibliotecário na Homol e conferir o que ele grava; medir o memorista no uso real; (2) gabarito no formato novo (pedidos reais da Homol, rótulo do Erick ou do Opus conferido — custo avisado antes); (3) só então treinar e validar contra o Sonnet (D24) e as metas (D41) | Erick: "Você testou com a nova estrutura do memorista e bibliotecário? … A gente não validou nada" |
| D55 | 27/11 | **Bibliotecas da árvore (ajusta D14):** scikit-learn (árvore rasa) exportada como **JSON de regras** lido pelo app — legível e sem dependência nova. LightGBM/LambdaRank e exportação ONNX (skl2onnx + onnxruntime) só se a árvore simples não bastar | Erick escolheu |
| D56 | 27/11 | **Árvore das memórias: organiza, resume e guia a IA — NÃO filtra a busca** (ajusta o desenho aprovado em 27/11 e D36). Experimento 1 (`scripts/arvore/experimento-descida.ts`, 0 tokens; tema → subtemas por Louvain até ramos de ~15): seguindo 2 ramos, a memória certa ficou FORA do caminho em 77% (acervo 592), 38% e 54% (caótico s7/s11); com 3 ramos, 48%/37%/43%. Olhando o acervo todo, com o MESMO número de candidatas, acha bem mais (592: 48% × 23% com 2 ramos). Logo: busca achatada (acervo todo, matemática: palavras, tema, data, descrição/gatilhos, + reordenador local sem tokens), nota do ramo como mais uma pista, IA só na dúvida; LightGBM (D14) quando houver rótulos (D54). Achado: mesmo achatada, só por sentido acha 48% (592, N=26) — o gargalo é a combinação matemática, não a estrutura | Erick: "os modelos matemáticos… é pra economizar IA e fazer por aproximação de palavras, tema, data e descrição; depois, se necessário, IA" |
| D57 | 27/11 | **Experimento 2 (sinais, 0 tokens, busca achatada; certa nas 8 primeiras):** Matheus/592: palavras 71% > sentido+palavras 68% > sentido 35%; caótico s7/s11: sentido+palavras 82%/89% (melhor); Erick uso real (gabarito aproximado = escolha do Sonnet, 96 pedidos): 15–19% em tudo (mede distância ao Sonnet, que traz extras). Tema e nível/data/importância quase não mudam a ordem (servem para organizar/desempatar); descrição ajuda no sintético e atrapalha no real. **O elo fraco é o modelo de sentido local** (35% no real × ~70% no sintético). Próximo: modelo de sentido mais forte em português e/ou reordenador local (sem tokens), medindo RAM/tempo (D44, P35) | `scripts/arvore/experimento-sinais.ts`, `casos-do-uso-real.mjs` |
| D58 | 27/11 | **Modelo de sentido local: trocar para `Xenova/multilingual-e5-small`** (com prefixos "query:"/"passage:"). Experimento 3 (`scripts/arvore/experimento-modelos.ts`, 0 tokens): no acervo real do Matheus (592), sentido sozinho 35% → 61% (8 primeiras) e 45% → 81% (20); com palavras 68% → 74% e 77% → 87%; mesma RAM do atual (+~1,2 GB no processo, qualquer modelo) e 26 ms por busca. mpnet-base: +2 GB e 2–3× mais lento, ganho menor — descartado. No sintético, sentido melhora (69% → 81%) e sentido+palavras cai um pouco (89% → 83%): vale o real. Atenção registrada: ~1,2 GB de RAM do processo de busca/vetores pesa no Mac de 8 GB (D44) — carregar só quando precisar. Implementar com troca do cache de vetores (o modelo entra na chave). **Não trocar sozinho:** o bibliotecário (ligado por padrão desde 27/11) usa limites de cosseno calibrados no MiniLM — repetida ≥ 0,95, tema ≥ 0,40 com folga 0,04, "parecida" ≥ 0,55 — e o e5 comprime as notas para cima (sem relação ≈ 0,7–0,8); a troca vem JUNTO com a recalibração desses limites, medida nos acervos com gabarito | P35/M4 fechados com dado |
| D59 | 28/11 | **Temas do bibliotecário só como sugestão** (não grava `tema:`; nem o do sentido nem o da IA). Simulação com o código real em cópias dos acervos caóticos (`scripts/arvore/simular-bibliotecario.ts`, gabarito em `verdade.json` do gerador, 0 tokens, 15 passadas): seguro (nada some, texto intacto, sem segredo), datas 99–100% certas, junções ~97% certas (70 de 75 textos idênticos; 2 erradas por frase-modelo; acha 0 de 34 repetidas reescritas — corte 0,95), mas **tema certo em ~15%** das soltas (36/229, 32/244) e ~127 memórias de ruído postas em temas. Causas: bola de neve (1ª passada 39%, depois 8%: o tema errado gravado puxa outras), pastas genéricas fora da lista (`importante`, `coisas`, `trabalho`), corte 0,40/folga 0,04 frouxo no MiniLM. `OpcoesPassada.gravarTemas` religa | Erick: "Sim, temas em simulação" |
| D60 | 28/11 | **Busca sem IA, versão 1 (fechada):** (1) acervo todo, sem filtro de tema nem descida pela árvore; (2) palavras (MiniSearch) + sentido (**e5-small**, prefixos query/passage) combinados por posição, com **pesos calibrados** (não 50/50); (3) tema, data, importância só desempate; (4) **corte calibrado por momento do pedido** (perguntando, conversando, decidindo, codando, dúvida, requisitos, testes, produção), com "nenhuma" quando a melhor é fraca (54% dos pedidos reais não precisam de memória); (5) IA só na dúvida, depois. Grafo: PageRank sobre ligações de sentido não acrescenta (medido 28/11: ±1 caso), porque repete o sentido — ganha peso quando as ligações vierem do uso real (P42), contradiz/substitui. Termos por regra: sem ganho (±2 de 45), não entram. Medição única: certa nas 8 primeiras (achar) + F1 do conjunto enviado (cortar) em s7, s11 e real (e o 592 no Windows), 0 tokens | Erick: "Aprovo, seguir" |
| D61 | 28/11 | **A memória pertence ao ASSUNTO, não à pasta onde nasceu.** Conferência do gabarito real pelo Erick (81 pedidos, `~/agent-code-ambiente-real/casos-conferido.json`): 13 correções — 7 pedidos marcados "nenhuma" precisavam da memória do trabalho em andamento (apuração do Instituto, pregão, Agent Code): o Opus julgou o pedido isolado, sem o assunto da conversa; 5 pedidos pediam memória que nunca foi criada (falha do memorista); `agent-code-mac` mora em `gabarito/` só porque nasceu numa conversa daqui. Regras: (1) **memorista** grava `tema:` pelo assunto, consultando o catálogo do bibliotecário (resumo + palavras de cada tema, não só nomes); na dúvida grava e marca *tema duvidoso*; (2) **bibliotecário** vigia as duvidosas e as de pasta ≠ assunto e instancia depois, só com certeza; o resto fica no **grafo das duvidosas** (memória ↔ projetos, com peso), em vez de chutar um tema; (3) regra que vale em vários projetos ganha tema próprio (ex.: `design-system` para "visual sempre por referência") ligado aos projetos que a usam; (4) a pasta da conversa é pista fraca, nunca filtro. Medido com o gabarito conferido: achar 81,5% nas 8 primeiras / 92,6% nas 20; cortar sem IA 50,6% × nunca mandar 44,4% | Erick: "a memória deve ser unicamente do agent code, independente de estar na pasta gabarito"; "cabe ao bibliotecário ficar de olho nisso"; "grafo separado nas duvidosas" |
| D62 | 28/11 | **Escolha nova no app, atrás de opção (F6):** Configurações › Seleção de memórias › "Busca + Haiku (teste)" (`memorySelector: 'busca'`, `escolhaNova.ts`). A busca local (palavras + sentido e5, pedido 0,25 × assunto da conversa 0,75) separa 8 candidatas; o Haiku decide com o prompt v2 ("o padrão é nenhuma", no máximo 2). Volta ao Sonnet sem decisão, com erro ou passados 20 s (D46); a 1ª mensagem depois de ligar costuma cair no Sonnet enquanto os vetores e5 são calculados. Subagentes seguem com o Sonnet. Medido antes (106 pedidos, `avaliar-ia-candidatas.ts`): v1 63,5% / v2 top 8 62,9% no total; nos 81 conferidos v1 73,2% → **v2 78,6%** (sem IA: 48%); nos 25 do Aproxima de rótulo automático 32% → 12% (rótulo provavelmente errado, não conta). A certa está entre as 8 em 83,5%. ~3,7 mil tokens por mensagem (Sonnet atual ~7,7 mil). Meta D41 (90%) ainda não alcançada: medir no uso real | Erick: "Ligar no Homol" |
| D63 | 28/11 | **Bibliotecário volta a GRAVAR o tema, só com certeza** (substitui o "só sugestão" da D59). Regra (`REGRA_GRAVAR_TEMAS`): sentido **e5** com corte **relativo** (o 1º tema se destaca dos outros daquela memória em ≥ 1,5 desvio e do 2º em ≥ 1 desvio — vale para qualquer modelo, ao contrário do 0,40 fixo do MiniLM, P55) **e** a busca por palavras na ficha do tema aponta o mesmo tema; pasta que não se parece consigo mesma (ex.: `coisas`, `importante`, `trabalho`) conta como genérica e nunca é destino. Sem certeza, não troca (fica no relatório). Medido (`scripts/arvore/medir-temas.ts`, 0 tokens): memórias reais (68, tema escondido uma por vez) regra antiga 37 trocas/28 certas (76%) → **22 trocas/22 certas**; acervo caótico s7 22% → 65%, s11 17% → 63% (os erros restantes são quase todos "ruído" com assunto, ex.: "usar índices no Postgres" → devops). O "15%" de antes era inflado pelo teste: 149 das 193 memórias "com tema" do acervo caótico são fragmentos sem assunto ("Rascunho: algo com Pedro"). Repetidas seguem no MiniLM (corte 0,95 medido nele). Tema sugerido pela IA continua sem gravar (`gravarTemasIA`, não medido). Limite: com 3 temas ou menos nada troca sozinho. Perfil pelo "miolo" do tema foi testado e piorou; não entra | Erick: "ele não tem que sugerir, ele mesmo tem que mudar" |
| D64 | 28/11 | **Catálogo de temas do usuário + z contra os outros.** (1) `bibliotecario/temas.md` na pasta de memórias (vai para o banco e as outras máquinas; não é memória, fica fora da busca): uma linha por tema, `- aproxima: morador, encomenda, DRE…`. Ganha do sentido quando aparecem 2 palavras diferentes de um tema só, ou 1 com o sentido concordando; memória sem `tema:` em pasta de OUTRO assunto muda pelo catálogo com 2 palavras e nenhuma do tema da pasta (D61). (2) O z do 1º tema passa a ser medido contra os OUTROS temas (z ≥ 2): some o limite de "3 temas ou menos nunca troca". Medido (e5, 0 tokens): reais 23/23 sem catálogo, **28/29 com o catálogo** do Erick (o erro: memória do Medstone com "migração", exceção aceita por ele); caótico s7 69%, s11 59% | Erick: "faz aí o que você disse que faltou" |
| D65 | 28/11 | **Teste nas memórias do banco (Neon, só leitura): 20 ativas** (14 Medstone, 4 agent-code, 1 eleições, 1 solta). Achou um erro da D63: a "pasta genérica pelo conteúdo" (dispersão relativa) marcou o Medstone como genérico num acervo de 2 projetos e mandaria as memórias dele para o agent-code (escondendo o tema: 18 trocas, 4 certas). Testado o vizinho mais próximo no lugar: no acervo caótico marca quase todas as pastas (as cópias de cada fato estão espalhadas de propósito). **Sai a medida pelo conteúdo; fica a lista de nomes, ampliada** (coisas, importante, trabalho, rascunhos, ideias, lembretes, pendentes, arquivo, tarefas, todo, anotacoes). Remedido (e5): banco 14/14 escondendo o tema, e no acervo como está nada a trocar (a solta "explicar de forma simples" fica em geral — certo); reais 23/23 e 28/29 com o catálogo; caótico s7 **88%** (26 trocas), s11 **83%** (12). As outras 56 memórias reais deste Mac estão na memória do próprio Claude Code (`~/.claude/projects/*/memory`), não no banco do app | Erick: "teste nas memórias do banco" |
| D66 | 28/11 | **Ordem: memorista rearmoniza, depois o bibliotecário passa** (não rodar a base em memória no layout antigo). `scripts/arvore/rearmonizar.ts` (regras do memorista: tema pelo ASSUNTO e só com certeza — senão fica sem `tema:` para o bibliotecário; gatilhos, termos, importância, contexto; datas do banco; corpo intocado) numa cópia das 20 do banco: 2 chamadas Sonnet, 24 mil tokens, US$ 0,12; tema com certeza em 20/20, todos coerentes com o assunto. Depois, o bibliotecário de verdade (`simular-bibliotecario`, agora com o MESMO preparo e opções do app — `prepararParaBibliotecario`, `gravarTemas`): 0 mudanças (nada repetido, nada sem tema, layout completo). Corrigido: o catálogo `bibliotecario/temas.md` era tratado como memória (ganhava datas e iria para a IA) | Erick: "rearmonize as memórias no novo layout com o memorista e depois o bibliotecário vai passar e refazer" |
| D67 | 28/11 | **Memorista no app + catálogo sempre existe.** (1) O passo "completar o layout antigo" do bibliotecário passa a usar as regras do memorista (`PROMPT_LAYOUT`): tema pelo assunto só com certeza (senão null), gatilhos, termos, importância, contexto; o app grava esse tema (`gravarTemasIA`, opções em `OPCOES_BIBLIOTECARIO_APP`, as mesmas da simulação). (2) **Memória no layout antigo espera o memorista**: tema mecânico, repetidas e catálogo só olham as que já têm gatilhos — antes a regra mecânica decidia na mesma passada, às cegas (mandou "explicar de forma simples" para agent-code). (3) **O catálogo `bibliotecario/temas.md` TEM que existir**: o bibliotecário cria na 1ª passada e acrescenta uma linha por tema novo (≥ 2 memórias no layout novo), com termos que aparecem em 2+ memórias do tema e em nenhuma de outro (sem hashes/números); nunca muda linha existente. Palavra única do catálogo só decide se o sentido já decidiu com certeza. Simulado com o fluxo do app nas 20 do banco (layout antigo): 20/20 rearmonizadas, temas 14 medstone, 4 agent-code, 1 eleições, 1 geral — todos certos; 0 repetidas; catálogo criado; 2 chamadas Sonnet, US$ 0,06 | Erick: "Memorista no app"; "o catálogo de temas TEM QUE existir" |

## 3. Desenho atual (aprovado em partes, spec ainda não escrita)

1. **Contrato de dados:** tempo de cada ida ao modelo e de cada ferramenta; uso de cada memória (`memory_usage`), `last_used_at`, `use_count`. Campos em `BANCO.md`.
2. **Arquivo de regras da memória:** como a IA (memorista) parametriza cada memória ao gravar — nível, tema, ligações. Bibliotecário segue o mesmo arquivo. **Rascunho em `REGRAS-MEMORIA.md` (26/11).**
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
| P1 | Criar o banco no Neon e ligar a nuvem no Mac ("manter este PC"); rodar `conferir-nuvem.mjs` | 25/11 (Erick) | ✅ Nuvem ligada no Mac em 26/11 (38 tabelas conferidas, backup antes). Falta rodar o `conferir-nuvem.mjs` |
| P2 | No Windows, ligar a mesma nuvem escolhendo **"manter a nuvem"**. P14 feito: antes, `git pull` e criar a frase-senha em Configurações › Dados › Cofre | 26/11 | Aberto |
| P3 | Conferir na 1ª vez: Neon deixa criar o banco `agent-code`? Sem internet, o que acontece? Latência de gravação | 26/11 | Aberto |
| P4 | Usar o app no Mac para juntar dados reais | a partir de 25/11 | Aberto |
| P5 | Conversa longa sobre a **busca de memórias** e a divisão memorista × bibliotecário (Erick pediu) | antes da spec | ✅ D26; busca em D27 (a estudar) |
| P6 | Aprofundar o **memorista atual** (o que grava, quando, quanto custa) — Erick ainda não conhece | antes da spec | ✅ 26/11: roda no fim do turno após filtro sem IA, cooldown 60 s, até 3 gravações, vê só 40 memórias; curador diário só correções |
| P7 | Confirmar D8 (datas por memória + histórico por versão) | antes da spec | ✅ D25 |
| P8 | Escrever a spec e revisar com o Erick | depois de P5–P7 | ✅ Revisada em 26/11 (noite): decisões D41–D46 aplicadas em `docs/superpowers/specs/2026-11-26-orquestracao-memorias-design.md` |
| P9 | Medições que faltam: quebra dos ~47 mil tokens fixos por bloco; ligar o rea no meio e ver se o cache é refeito | antes de mexer no contexto | Aberto |
| P10 | Levar à versão Windows os enxugamentos feitos no Mac | 26/11 | Aberto (já estava no `MEMORIA-E-PENDENCIAS.md`) |
| P11 | `.dmg` leva as skills pessoais do Mac (`.seed-skills`, 13). Não compartilhar sem tirar | sempre | Aviso |
| P12 | Login Google/Microsoft (D17) | só se a nuvem não bastar | Adiado |
| P13 | Rust: motor de busca do grafo (D7) | só com gargalo medido | Adiado |
| P14 | Corrigir o cofre para a nuvem (D18): frase-senha; nada da chave no banco | antes de P2 | ✅ Feito 26/11 (Mac): `vaultPassphrase.ts` — scrypt do Node (memória-dura, sem dependência nativa) em vez do Argon2id/libsodium; nuvem sem frase = cofre só no PC (e a cópia antiga em claro sai do banco); com frase = vai embrulhado e abre em outro PC; tela em Configurações › Dados › Cofre. Testado só em testes automáticos |
| P15 | Erick confirmar o modelo local × nuvem (D19) | 25/11 | ✅ Feito: confirmado |
| P16 | Pesquisa dos algoritmos de busca de memória, com links e o que aproveitar de cada (D22) | antes da spec | ◐ Parcial 26/11: desenho conferido contra a seção 6 (HippoRAG, GraphRAG, MemGPT, Zep, A-MEM batem; importância do Generative Agents virou D38; resumo do longo prazo/RAPTOR segue em D12). Faltam os links |
| P17 | Conferir no Windows se o cofre tem segredos (Configurações → Cofre) | 26/11 | Aberto |
| P18 | **Monitoramento antes × depois** (pedido do Erick): toda mudança da orquestração precisa mostrar se mudou algo. Fase 1: linha de base com 3 mensagens fixas no app de teste **antes** de ligar a nuvem e as mesmas **depois**, lidas do `turn-timing` do `sessions.log`. Fase 2: relatório automático (`turn-timing` + `llm_calls` + `conversation_turn_time`) por dia e por mudança. Fase 3: tela no app | 25/11 em diante | Aberto |

| P19 | **Ambiente controlado** (`%USERPROFILE%\agent-code-ambiente`, fora do repo): acervo de teste com 592 memórias de outro usuário, 20 casos com gabarito, avaliador `scripts/medicoes/avaliar-escolha-memorias.ts` (Sonnet × Haiku × busca sem IA). 1º teste: escolha de memórias. 2º teste (D23): uma passada de consolidação no acervo e a escolha de novo, para medir quanto o memorista inteligente ajuda | 26/11 | ✅ Montado e medido (ver 4c). Próximo: algoritmos de busca contra a linha de base |
| P20 | **Ontem × hoje no app real (Windows):** rodar a mesma bateria de 25/11 (oi-2x e pergunta-codigo, 592 memórias, 3 repetições) no código de hoje (seletor Sonnet + escolha em paralelo) e comparar tempo até o 1º texto e tokens | 26/11 | ✅ Medido (rodada 2026-11-26-16-47-hoje-sonnet): 1º texto oi 17,4→7,2 s; 2ª msg 12,8→5,3 s; código 16,7→6,6 s; tokens/tarefa 167k→153k; nota 100%. Atenção: ~2 s do ganho vêm da bateria sem os hooks pessoais (subida do CLI 2,5→0,2 s), o que não vale no uso real |
| P21 | **Algoritmos de busca, sem IA (D6):** busca local (palavras + sentido + recência) → níveis → grafo/hierarquia; quantas entram por mensagem (3/5/8, D27); comparar contra a linha de base D24. *(A ideia anterior, "pré-filtro que manda 30–50 candidatas ao Sonnet", foi descartada pelo Erick: fora do escopo)* | 26/11 | ◐ 26/11: busca local na lista solta medida (até 8 = 63%, MMR piorou). **Parado por decisão do Erick:** foco agora é construir a estrutura (grafo, decisão, busca — D30–D40), não testar a lista solta |
| P22 | Comparativo diário (principal × teste) só dá veredito com 20+ pedidos dos dois lados (antes marcava 'teste melhor −100%' com 0 pedidos). Para valer, usar o app de teste no dia a dia | 26/11 | ✅ Corrigido o veredito; uso do app de teste pendente |
| P23 | **Busca no grafo + 1ª passada do bibliotecário** (F2 + prévia da F3) | 26–27/11 | ◐ Construído e medido no Mac com acervo de mentira, acervo caótico (600) e **81 pedidos reais** (§4d–4f). Com IA de retaguarda e layout novo: 79% com 3,2 mil tokens/mensagem (Sonnet hoje: 43% com 7,7 mil). **27/11, acervo de 592 (§4g):** 61% sem IA, 56% com retaguarda (Sonnet 93%): cortes fixos apertados demais → P39. Falta a meta de 90% |
| P24 | **Visualizador dos grafos** (D39): página separada em `%USERPROFILE%\agent-code-ambiente\visualizador\index.html`, código em `scripts/visualizador-grafo/` (graphology + sigma). Vira tela do app depois da estrutura pronta | 26/11 | ✅ Página feita (33 temas, 62 ligações entre temas, 731 entre memórias); tela no app em aberto |
| P25 | **Suíte completa de testes pesa na RAM** (13 processos, >40 min, RAM a 88%): rodar com `--maxWorkers=2` ou só os testes das partes mudadas antes de subir | sempre | Aviso |
| P26 | Quadro do app principal: decisões do Erick pendentes — rever o pré-aquecer do CLI (ADR-0001) e os 3 cartões do Codenotch (o gancho voltou ao `~/.claude/settings.json`). Os outros 10 cartões "a fazer" já estão feitos e podem ser arrastados para concluído | quando der | Aberto |
| P27 | Limpar as pastas de teste do instalador Homol neste PC (`%APPDATA%\agent-code-homol` etc.) | opcional | Aberto |
| P28 | **Checklist do trabalho sem o acervo de teste** (Mac): revisão da spec, acervo fictício, banco, memorista revisado (modelo rodando de ponta a ponta), construção do bibliotecário, busca no grafo e visualizador — `docs/superpowers/specs/2026-11-26-orquestracao-memorias-design.md` §11. O que depende do acervo ficou no grupo H | 26/11 | ◐ 27/11: A, B, D3–D7, E (quase todo) e F feitos. Abertos: C (banco), D2/D8 (P41), E6/E8/E9 (P42), G (visualizador) |
| P29 | **Acervo de teste ficou no Windows** (`%USERPROFILE%\agent-code-ambiente`: 592 memórias, 20 casos, vetores, visualizador). Copiar para `~/agent-code-ambiente` no Mac para medir aqui, ou medir no Windows (grupo H do §11) | quando estiver no Windows | ◐ 27/11: medido no Windows (§4g), sem copiar para o Mac. Falta medir de novo depois de P39 e com gatilhos nas 592 |
| P30 | **Agent Code lento no uso real** (Erick, 26/11): na conversa normal, cada pedido fazia **60–70 ações** e demorava muito para desenvolver. A análise agora mostra ações por pedido e por tipo (`scripts/analise-conversas`, seções "Ações por pedido" e "De onde vêm as ações"). Rodar `node scripts/analise-conversas/analisar.mjs` no Windows, achar o tipo que domina e cortar, medindo antes × depois. Suspeitas (não confirmadas): TaskCreate/TaskUpdate a cada passo, releitura de documentos grandes, testes depois de cada mudança. Até lá, desenvolvimento pesado no Claude Code direto | próxima vez no Windows | Aberto |
| P31 | Saber **qual app** foi usado no dia (principal 0.1.185 congelado, Homol 0.1.192 ou Mac): o principal não tem nenhuma das melhorias, e isso muda a leitura de P30 | junto com P30 | Aberto |
| P32 | **Decidir D47** (tema como peso, não como filtro) e **D48** (layout novo: tema, gatilhos, termos, datas gravados pelo memorista) | próxima conversa | ✅ 27/11: as duas aprovadas |
| P33 | **Conferir o gabarito dos pedidos reais** (`~/agent-code-ambiente-real/revisao.md`, M1) | antes de confiar na nota | Aberto |
| P34 | Avaliação com conversas inteiras e repetições + juiz (M2, M3) | depois de P33 | Aberto |
| P35 | Modelo de sentido mais novo, com RAM e 1ª carga medidas (M4, D44) | sem custo de tokens | Aberto |
| P36 | Degraus Haiku → Sonnet e escolha em paralelo com o envio (M5, M6) | para reduzir o tempo | Aberto |
| P37 | Implementar no app: memorista grava o layout novo (D48/F4), bibliotecário completa gatilhos das memórias antigas, busca nova atrás de opção (F6) | depois de P32 | ◐ 27/11 (commit `5c21cf2`): memorista e bibliotecário feitos e vistos no app real (D50). 28/11: busca nova atrás de opção com volta ao Sonnet feita (D62); falta medir no uso real (M9) |
| P38 | Bibliotecário: lista de **pastas genéricas** (ex.: `projetos`), que não são tema; hoje ele chega a mandar memória para lá (visto na fumaça) | antes de ligar de verdade | ✅ 27/11 (`456e0c3`): lista `PASTAS_GENERICAS` (projetos, outros, diversos, notas…). Junto: memória **importada** de arquivo tinha `created_at` = hora da importação; agora a data vem do arquivo e, sem data confiável, o bibliotecário não escreve |
| P39 | **Calibrar os cortes da busca por acervo** em vez de números fixos (§4g: 0,55/0,75 do acervo de mentira cortam demais no de 592). Fora do app, com scikit-learn (regressão logística sobre as notas), gerando um arquivo pequeno que o app lê | antes de medir a busca de novo | Aberto |
| P40 | Erick lê o relatório do bibliotecário em simulação (`<dados do app>\bibliotecario\ultima-passada.md`) e decide ligar "Organizar de verdade" (Configurações › Memorista) | depois de P38 | ◐ 27/11: relatório lido na Homol real (146 memórias): datas em 132, gatilhos em 126 (~13 h, ~65 mil tokens), 1 tema duvidoso (`apura-logo…` → assinaturas-2d), 0 repetidas. Falta o Erick ligar · ✅ **28/11 (Mac, memórias reais do Erick): rodado de verdade** — o app importou as 51 de `subir-banco` (total 78) e o bibliotecário fez 45 passadas (emenda de 1 min): 78/78 no layout novo, temas por assunto (medstone 27, aproxima 12, agent-code 9, brotai 8, transfer 5, plataforma-matos 4, gabarito 4, geral 3, itp 2, design-system 2, sobra 1, eleições 1), 0 repetidas, 0 soltas, catálogo completado sem mudar as linhas do Erick, 44 chamadas à IA (tokens não eram registrados; estimativa 450–530 mil). Juiz (`conferir-bibliotecario.mjs`, 52 antes × 79 depois): nada sumiu, texto intacto, datas válidas, sem segredo. Relatório passa a mostrar os tokens de cada passada |
| P41 | Memorista: conferir falhas (gate do TypeSafe, cooldown, limite da conta, reserva GPT) e custo por turno antes × depois (spec §11 D2, D8) | quando der | Aberto |
| P42 | Tabela de uso das memórias (`memory_usage`, grupo C da spec): base de `usadas_juntas`, dos níveis por uso e da importância ajustada pelo uso (E6, E8). Arquivos por nível (E9) depois | depois de P40 | Aberto |
| P44 | **Curador diário roda no principal e na Homol** sobre as mesmas conversas de `~\.claude` (curadoria em dobro; visto no comparativo de 27/11). Decidir: desligar na Homol (o memorista novo cobre) ou separar por app | quando der | Aberto |
| P45 | **Caso real do Yann (27/11, 0.1.184 original):** "projeto de workspace para a equipe, baseado no agent code" trouxe 10 memórias sem relação = exatamente o top 10 da **busca por palavras** (plano B quando a IA não decide). Mesma mensagem nas 219 memórias dele: palavras 10 lixo; **Sonnet (0.1.193) 12, com sentido** (25,9 mil tokens); grafo sem IA 8 misturadas; **grafo + retaguarda 0** (quieta demais: perdeu `meu-humano`, marca 2D, Nexos). Ações: (a) Yann na Homol; (b) plano B por palavras não mandar nada quando a nota é baixa e espalhada; (c) caso entra na calibração (P39) | — | Aberto |
| P46 | **Bibliotecário: temas duplicados por nome de pasta** (acervo do Yann: `plataforma-2d` × `2d-plataforma`, `2d-hub` × `hub`). Hoje ele compara memória com memória, não pasta com pasta: sugerir juntar temas parecidos (perfil de sentido + nome) | antes de ligar no acervo do Yann | ✅ 27/11 (`f3674874`): sugestão no relatório ("Temas que parecem o mesmo — juntar?"), só nome em outra ordem ou com prefixo genérico a mais + sentido ≥ 0,6. Yann: acha os 2 pares; Homol do Erick: nenhum falso. Juntar continua decisão do usuário |
| P47 | **A importação automática travou a janela da Homol** (27/11, 1ª passada: 7 conversas grandes de uma vez). Ler a origem, montar os documentos e gravar rodam no processo principal. Corrigir: trabalho pesado fora do processo da janela (como a fila de gravação), uma conversa por vez com pausa, e só com o app ocioso (sem agente trabalhando) | **urgente**, antes de alguém mais usar | ✅ 27/11 (0.1.196): texto + worker + uma por vez + só ocioso; medido 178 ms no main |
| P52 | **Neon: juntar antes de trocar.** No Neon só está o Mac (0.1.191; 20 memórias do curador — medstone 14, agent-code 4, eleicoes 1, 1 solta; 2 conversas). A troca do app escolhe um lado e substitui o outro (com backup). Trazer as do Mac para a Homol sem duplicar → Homol "manter este PC" → Mac "manter a nuvem" | próxima | Aberto |
| P53 | **Memórias do Yann (219) para teste**, sem as pessoais. Triagem iniciada: tipos = conhecimento 71, decisão 63, infra 40, correção 29, feedback 15, preferência 1 (nenhuma `type: user`); pessoais prováveis: `compartilhado/meu-humano`, `pasta-pessoal-yann`, `pedido-ao-matheus`, caminhos do PC dele (9), `docker-vhdx-antigo-wsl`; "senha/token" deu muito falso positivo (token de design) — conferir valor de verdade. Destino a decidir: instância de teste isolada (recomendado) × Homol × Neon | antes de testar | ◐ Triagem |
| P54 | **Trocar a senha do Neon** (`agent-code_owner`): a string de conexão foi colada no chat em 27/11 | Erick | Aberto |
| P55 | Trocar o modelo de sentido para o **multilingual-e5-small** junto com a recalibração dos limites de cosseno (bibliotecário: repetida 0,95, tema 0,40/0,04, parecida 0,55; busca: pisos) — D58 | depois da 1ª passada validada | Aberto |
| P56 | **Árvore das memórias** (D56): tema → subtemas por Louvain, nomes (palavras típicas; Haiku só nos sem nome claro), resumos, IDs estáveis, caminho no cabeçalho, `arvore.json`, visualizador; usada para organizar, guiar a IA e a ferramenta "buscar memória" — não como filtro. Depois, o modelo LightGBM com gabarito no formato novo (D54) | depois de P55 | Aberto |
| P57 | **Login do Claude caiu no Mac** (28/11 tarde): o CLI global e o do app respondem "Not logged in"; antes funcionou (44 chamadas do bibliotecário de manhã). Trava todo teste com IA (simulação do bibliotecário com tokens, fumaça das memórias P43, medição da busca nas memórias reorganizadas). Refazer o login (Erick: app › Conectar conta, ou `claude` no terminal) | antes dos testes com IA | Aberto |
| P58 | "Primeiros passos" mostrou **"Conta conectada" ✓** com o login caído (fumaça do Preview, 28/11). Ver se a verificação só não terminou a tempo ou se o card trata "não deu para confirmar" como conectado | quando der | Aberto — a investigar |
| P59 | Testes de 28/11 no Mac: suíte completa 9058 ✅ / 21 ❌ em 2 arquivos — `planningBridge` só falha com a máquina carregada (passa sozinho); `previewGuard` recusava como "erro" (não "bloqueado") caminho de rede no Mac porque a checagem de absoluto vinha antes — **corrigido** (rede primeiro, em qualquer sistema). Fumaça do Preview no app real: 5/5 arquivos abertos, tabela do CSV conferida na captura. Simulação do bibliotecário passa a levar os tokens ao relatório (mesmo contrato do app) | 28/11 | ✅ (falta só o login para a parte com IA, P57) |
| P48 | Janela de cartão do **Escritório 3D** ainda sem o "Pode fazer" (o detalhe do Quadro já tem) | quando der | Aberto |
| P49 | Retrabalho visto no uso real (27/11): o agente **parou no meio** e foi preciso mandar "Continua"; uma **falha ao salvar um download** ("deu ruim pra salvar o arquivo") | próxima rodada de correções | Aberto |
| P50 | Tempo por pedido na Homol: os pedidos lentos fazem 13–17 "rodar script na página" e 8–13 capturas — ver se o lembrete de conferir a tela pede conferência demais (liga com P30) | junto com P30 | Aberto |
| P51 | Yann instalar a Homol 0.1.195 (prompt entregue: release ou gerar da branch pública `homol-0.1.195` do original) e mandar os casos dele | quando ele puder | Aberto |
| P43 | Rodar de novo `scripts/bateria/fumaca-memorias.mjs` (o script foi corrigido sem nova rodada) | na próxima mudança do memorista | Aberto |

## 4f. Avaliação contra as metas (27/11, Mac) — chegamos ou não?

Metas aprovadas (D41, D24): **sem IA** ≥ 75% e < 200 ms; **com IA de retaguarda** ≥ 90% com ≤ 15 mil tokens por
mensagem; tokens é a métrica principal de custo. Melhor configuração medida: **busca nova + IA de retaguarda + layout
novo das memórias**, nos 81 pedidos reais (§4e).

| Meta | Alvo | Medido | Chegou? |
|---|---|---|---|
| Tokens por mensagem (com IA) | ≤ 15 mil (hoje 7,7 mil no acervo real) | **3,2 mil** (−59% do Sonnet) | ✅ |
| Tempo sem IA | < 200 ms | 10–40 ms | ✅ |
| Tempo com IA | (sem meta; Sonnet 3,5 s) | 2,8 s (IA em 60 de 81) | ◐ melhor, mas ainda espera a IA |
| Estabilidade sem IA | 100% | 100% | ✅ |
| Nota com IA | ≥ 90% | **79%** (Sonnet hoje: 43%) | ❌ falta 11 pontos |
| Nota sem IA | ≥ 75% | 59% | ❌ |
| Achar quando precisava | (Sonnet 99%, mas com lixo) | 70% | ❌ ponto fraco |
| Ficar quieto quando não precisava | (Sonnet 14%) | 87% | ✅ |

**Resposta curta:** em **custo e velocidade, sim** — menos da metade dos tokens, mais rápido e muito menos memória
inútil no contexto do que o seletor de hoje. Em **qualidade, ainda não**: a nota (79%) passou longe do Sonnet de hoje
(43%), mas não chegou aos 90% combinados, e o ponto fraco é **achar a memória quando ela é necessária** (70% × 99%).

**Ressalvas da medição (pesam na confiança):**
- gabarito feito pelo Opus e **ainda não conferido pelo Erick** (`~/agent-code-ambiente-real/revisao.md`);
- 81 pedidos, **1 repetição**, **sem o juiz** (toda memória a mais conta como erro);
- pedidos vindos só de 3 origens neste Mac (Gabarito/agent-code, conversas avulsas, geral); outros projetos só têm memórias;
- cada pedido é avaliado com só as 2 mensagens anteriores, não com a conversa inteira (o tema da conversa não se acumula).

### O que pode ser melhorado e estudado (ordem sugerida)

| # | Ideia | Por quê | Custo para medir |
|---|---|---|---|
| M1 | Erick confere o gabarito (`revisao.md`) | Sem isso a nota pode estar enviesada pelo Opus | 0 tokens |
| M2 | Repetir 3× e ligar o juiz das extras | D2: só vale ganho acima da variação | ~750 mil tokens |
| M3 | Avaliar conversas inteiras (tema acumulado) em vez de pedido + 2 anteriores | No app o tema da conversa persiste (D32); hoje o teste começa do zero | baixo (sem IA) + 1 rodada |
| M4 | Modelo de sentido mais novo (ex.: multilingual-e5 / bge-m3), medindo RAM e 1ª carga (D44) | 5 de 37 certas não chegam às 20 candidatas; paráfrase fraca | 0 tokens (sem IA) |
| M5 | Degraus de verdade: Haiku primeiro, Sonnet só se o Haiku ficar inseguro (D36) | IA em 60 de 81: um modelo mais rápido reduz o tempo | 1 rodada |
| M6 | Rodar a escolha em paralelo com a preparação do envio (já existe para o seletor atual) | Esconde os ~2,8 s da IA atrás do resto do envio | 0 tokens (no app) |
| M7 | Qualidade dos gatilhos: o memorista escreve com as palavras reais das conversas que geraram a memória | Gatilhos gerados "de fora" ainda erram o jeito do Erick pedir | ~40 mil tokens |
| M8 | Ampliar o teste real: as 592 memórias e os pedidos do Windows (P29) | Mais volume e mais projetos | Windows |
| M9 | Ligar no app Homol atrás de opção, com volta automática ao Sonnet (D46/F6), e medir na bateria | Prova no uso real | bateria |

## 4g. Acervo de 592 no Windows (27/11, 20 casos, 1 repetição, juiz Sonnet, memórias SEM gatilhos)

| Seletor | Nota | Cobertura | Memórias/pedido | Tokens/mensagem |
|---|---|---|---|---|
| Sonnet hoje (D24) | 93% | 92% | 8,0 | ~60 mil |
| grafo-ia, peso, piso 0,55, relativo 0,75 | 56% | 54% | 1,8 | 3,3 mil |
| grafo sem IA, peso, piso 0,55, relativo 0,75 | 35% | 35% | 1,1 | 0 |
| grafo sem IA, peso, piso 0,45, relativo 0,75 | 55% | 53% | 2,1 | 0 |
| grafo sem IA, peso, piso 0,40, relativo 0,35 | **61%** | 59% | 6,3 | 0 |
| grafo sem IA, filtro, piso 0,40, relativo 0,35 | 47% | 44% | 5,1 | 0 |

Leitura: (1) **tema como peso confirma D47** aqui também (+14 pontos sobre filtro); (2) os cortes de D47 (0,55 / 0,75),
calibrados no acervo de mentira, **cortam demais** neste acervo: precisão 100%, mas cobertura baixa; (3) a IA de retaguarda
herda essa busca curta (melhor sentido abaixo de 0,40 → "nada", sem perguntar) e fica em 56%. Os cortes precisam ser
calibrados por acervo, não fixos. **Medições pausadas pelo Erick (27/11):** não gastar tokens testando a busca até ela
estar pronta; o próximo passo é construir (P37), e só depois medir.

## 4d. Acervo caótico — pior cenário (26/11 noite, Mac, sem juiz)

Gerador: `scripts/medicoes/ambiente-memorias/gerar-acervo-caotico.mjs` (600 memórias de mentira, 20 temas, alguns
parecidos; soltas na raiz, pasta genérica ou errada, sem cabeçalho/data, erros de digitação, repetidas, contradições,
memórias com dois assuntos, ruído dentro e fora do tema; 64 perguntas com gabarito e etiquetas). Análise por cenário:
`analisar-caotico.mjs`. Calibrado na semente 7 e **conferido na semente 11** (acervo que a busca não viu).

| Seletor (sem IA) | Nota s7 | Nota s11 | Observação |
|---|---|---|---|
| lexical | 14% | 18% | — |
| local-hibrido | 41% | 35% | base anterior |
| grafo, tema como **filtro** (D36), piso 0,55 | 42% | 32% | zera "dois assuntos" e "regra geral"; soltas na raiz 18% |
| **grafo, tema como peso**, piso 0,55, relativo 0,75 | **49%** | **49%** | igual nos dois acervos; "nada se aplica" 80% |

Achados: (1) sem piso de sentido, a busca sempre trazia algo ("conta" casava com "prestação de contas") — corrigido;
(2) vizinhos do grafo entravam sem relação com o pedido — corrigido; (3) **tema como filtro esconde** as soltas, as
regras gerais e o 2º assunto do pedido — com tema como peso a nota sobe ~+10 pontos nos dois acervos; (4) pergunta
com outras palavras continua fraca (13%): é o limite do sentido local, alvo dos degraus de IA (etapa 6).
Pergunta direta: 79%; com erro de digitação: 46%; tema parecido: 48%.

## 4e. Pedidos reais do Erick (26/11 noite, Mac)

`scripts/medicoes/ambiente-real/` monta, fora do repo, as 73 memórias reais (9 projetos) e 81 pedidos reais sorteados
das conversas gravadas (com as 2 mensagens anteriores como contexto); gabarito pelo Opus (~300 mil tokens — usado sem
avisar o Erick; regra nova: modelo caro só com aviso). 44 pedidos não precisavam de memória, 37 precisavam.

| Seletor | Nota | Não precisava → ficou quieto | Precisava → achou | Custo |
|---|---|---|---|---|
| Sonnet (hoje) | 43% | 14% | 99% | US$ 2,32 / 81, 3,5 s |
| grafo sem contexto | 57% | 99% | 8% | 0 |
| grafo com contexto, piso 0,55 | 58% | 95% | 14% | 0 |
| grafo com contexto, piso 0,45 | 59% | 72% | 42% | 0 |

Leitura: pedidos reais são curtos e dependem da conversa; o contexto ajuda, mas sozinha a busca troca "quieta"
por "achar". Próximo passo: **IA de retaguarda** (Sonnet só na zona de dúvida, com ~10 candidatas).

**IA de retaguarda medida** (`orquestracao/degraus.ts`, seletor `grafo-ia`): busca decide sozinha se o melhor sentido
≥ 0,62; nada parecido (< 0,30) → nenhuma; no meio, o Sonnet escolhe entre as 10 melhores candidatas.

| Seletor | Nota | Quieto quando não precisava | Achou quando precisava | Tokens por mensagem |
|---|---|---|---|---|
| Sonnet (hoje) | 43% | 14% | 99% | 7,7 mil |
| grafo (piso 0,45) | 59% | 72% | 42% | 0 |
| **grafo + retaguarda** | **67%** | 75% | 58% | **2,9 mil** (−63%) |

A IA foi chamada em 71 de 81 (zona de dúvida larga demais) com ~3,3 mil tokens por chamada. Próximos ajustes:
estreitar a zona e montar as candidatas também pelo tema da conversa (a certa às vezes não está entre as 10 por sentido).

**Ajustado (2ª rodada):** diagnóstico grátis mostrou que semelhança alta não garante acerto (busca sozinha 2/8), que
abaixo de 0,40 a busca sozinha já acerta 16/21, que o tema da conversa erra (12/37) e que 20 candidatas trazem a certa
em 29/37 (10 → 25/37). Mudanças: 20 candidatas por sentido, contexto 600 caracteres, candidata em 120 caracteres,
"nada parecido" < 0,40 sem IA, atalho "confiante" só ≥ 0,80.

| Seletor | Nota | Quieto quando não precisava | Achou quando precisava | Tokens por mensagem | Chamadas à IA | Tempo médio |
|---|---|---|---|---|---|---|
| Sonnet (hoje) | 43% | 14% | 99% | 7,7 mil | 81/81 | 3,5 s |
| grafo + retaguarda (1ª) | 67% | 75% | 58% | 2,9 mil | 71/81 | 3,4 s |
| **grafo + retaguarda (2ª)** | **75%** | **86%** | 62% | **3,2 mil** (−59%) | 60/81 | 3,0 s |

Ponto fraco: achar quando precisava (62% × 99% do Sonnet). Próxima alavanca: layout das memórias (gatilhos com as
palavras do usuário, gravados pelo memorista).

**Layout novo das memórias (ideia do Erick, 27/11):** no cabeçalho de cada memória, `tema`, `gatilhos` (3–6 jeitos de o
usuário pedir aquilo, com as palavras dele) e `termos` (nomes próprios, números, sinônimos). Gerados para as 73 memórias
reais por `scripts/medicoes/ambiente-real/gerar-gatilhos.ts` (Sonnet vendo só a memória, nunca as perguntas do teste;
~75 mil tokens, uma vez só). A busca compara o pedido com o texto e com cada gatilho; a decisão de chamar a IA usa só o
texto (gatilhos borram "nada parecido"). Com o layout novo, a certa chega às 20 candidatas em 32/37 (antes 29/37).

| Seletor | Nota | Quieto quando não precisava | Achou quando precisava | Tokens por mensagem | Tempo médio |
|---|---|---|---|---|---|
| Sonnet (hoje) | 43% | 14% | 99% | 7,7 mil | 3,5 s |
| retaguarda, layout atual | 75% | 86% | 62% | 3,2 mil | 3,0 s |
| **retaguarda, layout novo** | **79%** | **87%** | **70%** | **3,2 mil** (−59%) | **2,8 s** |

Busca sozinha com o layout novo empata (59%): o ganho aparece com a retaguarda. Decisão proposta D48.

## 4c. Ambiente controlado — resultados (26/11, Windows, 20 casos × 3 repetições, juiz Sonnet)

Acervo de teste: 592 memórias de outro usuário (`%USERPROFILE%\agent-code-ambiente`, fora do repo).
Seletor = o código do app de hoje (`selectMemoriesWithHaiku`, modelo Sonnet 5.5), chamado por script.
Nota = F1 por pedido (extras julgadas pelo Sonnet: útil conta a favor, neutra fora, atrapalha contra).

| Cenário | Nota | Cobertura | Memórias/pedido | Extras que atrapalham | **Tokens de entrada/mensagem** | Tempo | Mesma escolha nas 3 rep. |
|---|---|---|---|---|---|---|---|
| Sonnet, acervo original | 93% | 92% | 8,0 | 0,0 | **~59.900** | 4,9 s | 30% |
| Sonnet, acervo consolidado (548) | 92% | 93% | 7,6 | 0,2 | **~57.100** | 4,9 s | 30% |
| Busca por palavras (sem IA) | 48–50% | 45–48% | 9,9 | ~0,1 | 0 | ~0 s | 100% |
| **Algoritmo sem IA (palavras + sentido local + recência), corte 0,35** | 53% | 50% | 5,0 | 0,0 | **0** | ~60 ms | 100% |
| Algoritmo sem IA, corte 0,35, até 8 | 60% | 57% | 6,3 | 0,0 | **0** | ~46 ms | 100% |
| **Algoritmo sem IA, sem corte, até 8 (melhor até agora)** | **63%** | **60%** | 8,0 | 0,05 | **0** | ~46 ms | 100% |
| Algoritmo sem IA, até 3 / até 5 (sem corte) | 48% / 53% | 46% / 50% | 3,0 / 5,0 | 0,05 | 0 | ~50 ms | 100% |
| Com diversidade MMR (λ 0,7), qualquer quantidade | 39% | 37% | 3–8 | 0 | 0 | ~45 ms | 100% |

Conclusões:
- **3/5/8 por mensagem (D27, 26/11):** mais memórias = mais cobertura (3→46%, 5→50%, 8→60%), quase nada atrapalha. O teto hoje é a **cobertura**, não a quantidade. **MMR piorou** (37%): as memórias certas de um mesmo pedido são parecidas entre si e se excluem; e o MMR usa só o sentido, perdendo as palavras. Não entra assim.
- O seletor de hoje **acerta bem** (93%) e quase nada do que traz a mais atrapalha. A "precisão 36%" da prova era gabarito rígido demais.
- O problema é **tokens e estabilidade**: ~60 mil tokens de entrada por mensagem só para escolher (ele lê os cabeçalhos de todas as memórias) e só 30% dos pedidos repetem a mesma escolha.
- **Consolidação (D23) feita assim não mexe no ponteiro:** 592 → 548 (36 fusões, 7,4%), −5% de tokens, nota igual. O consolidador não marcou **nenhuma contradição** (juntou duas regras de branch de um projeto como "complementares"; a dupla do commit nem caiu no mesmo grupo) — limitação a corrigir antes de usar como memorista.
- **Alvo dos algoritmos (próxima fase):** manter a nota perto de 93% cortando os ~60 mil tokens/mensagem — ex.: pré-filtro rápido (palavras + semelhança local) que manda ao Sonnet só ~30–50 candidatas em vez de 592 cabeçalhos — e aumentar a estabilidade.

Ferramentas (no repo, sem dado real): `scripts/medicoes/avaliar-escolha-memorias.ts` (+ métricas, juiz `juiz-memorias.ts`), `consolidar-memorias.ts`, `traduzir-casos.ts`, `censo-memorias.mjs`. Formato dos casos: `scripts/medicoes/ambiente-memorias/LEIAME.md`.

## 4b. Primeira medição real (Mac, 25/11, **1 mensagem só — indício, não conclusão**)

`turn-timing` de uma mensagem no app de teste: 16,6 s no total, dos quais **7,2 s antes de enviar ao modelo**:
catálogo de skills **4,0 s**, escolha de memórias (Sonnet) **~3,2 s** depois dos catálogos (não ficou em paralelo),
início do CLI 0,3 s; primeira resposta do modelo em 9,8 s. Confirmar com mais mensagens (P18).

## 5. O que já existe e não pode quebrar

- `memory_propose` é o único caminho de gravar memória (arquivo + índice + tabela). Bibliotecário usa o mesmo.
- Cofre: segredos viram `{{secret:nome}}`; nada da orquestração pode copiar valores do cofre para grafo, índice ou logs.
- `context_turn.memories_json` guarda quais memórias entraram em cada turno: é a fonte do backfill.
- Curador diário (`memoryCurator.ts`), escolha de memórias por mensagem (`memorySelectionHaiku.ts`, hoje com Sonnet 5.5) e gate do TypeSafe (`typesafe/memoryGate.ts`).
- O orçamento do `resources/agent.md` está no limite (sobram ~70 bytes): regra nova exige enxugar outra.

## 6. Pesquisas a ler (D22) — lista inicial, de memória, a confirmar com links na pesquisa

| Trabalho | O que faz | Ligação com o nosso desenho |
|---|---|---|
| Generative Agents (Park et al., Stanford, 2023) | Nota de cada memória = recência (decaimento exponencial) + importância + relevância | Exatamente a "pontuação = semelhança × recência" (D6, D8) |
| MemGPT / Letta (2023) | Memória em camadas: núcleo sempre no contexto, memória de recordação e arquivo; o próprio agente busca nas camadas por ferramenta | Níveis fast/curto/médio/longo (D9) e a ferramenta "buscar memória" (D10) |
| HippoRAG (2024) | Grafo de conhecimento + PageRank personalizado a partir dos termos da pergunta | Grafo e vizinhos prováveis (D13) |
| GraphRAG (Microsoft, 2024) | Agrupa o grafo em comunidades (Leiden) em vários níveis, com resumo de cada uma | Hierarquia tema → subtema → memória; leidenalg (D14) |
| RAPTOR (2024) | Árvore de resumos recursivos: folhas são textos, nós de cima são resumos | Longo prazo consolidado em resumos (D12) |
| Zep / Graphiti (2025) | Grafo de conhecimento com tempo: quando o fato valeu e quando foi registrado | Datas de criação/modificação nas ligações (D8) |
| A-MEM (2025) | Memória agêntica no estilo Zettelkasten: cada nota nova cria ligações e atualiza as antigas | Bibliotecário reorganizando e ligando memórias (D11) |
| Mem0 (2025) | Camada de memória com extração, atualização e grafo opcional | Referência de produto pronto, para comparar |
