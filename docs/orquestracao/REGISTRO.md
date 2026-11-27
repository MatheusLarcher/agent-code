# OrquestraÃ§Ã£o de contexto e memÃ³rias â€” registro

Tudo o que foi decidido, proposto e deixado em aberto, em ordem. Nada sai daqui sem ser marcado como feito
ou descartado (com o motivo). Substitui a proposta original do `docs/adr/0002-orquestrador-de-contexto.md`.

Levantamento do banco e passo a passo da nuvem: `docs/orquestracao/BANCO.md`.

---

## 1. O problema (25/11/2026)

- Contexto, skills, ferramentas e memÃ³rias deixam o agente **lento** e **caro**; as memÃ³rias entram sem controle.
- **Prioridade escolhida pelo Erick:** lentidÃ£o da **tarefa inteira** (nÃ£o sÃ³ a 1Âª resposta).
- De onde vem o tempo de uma tarefa: nÃºmero de idas ao modelo Ã— tempo de cada ida (que cresce com o contexto).
  Pior pedido real (Windows): 39 idas, 5,7 milhÃµes de tokens, contexto atÃ© 406 mil, 4 minutos.

## 2. DecisÃµes

| # | Data | DecisÃ£o | Motivo |
|---|---|---|---|
| D1 | 25/11 | ADR-0002 **nÃ£o aprovado como estava** | Premissas nÃ£o medidas: (a) ligar ferramenta no meio refaz o cache â€” provavelmente nÃ£o, porque as ferramentas do MCP jÃ¡ entram escondidas e sÃ£o buscadas com ToolSearch; (b) de onde vÃªm os ~47 mil tokens fixos; (c) a fase "registro de uso" duplicava dados que o banco jÃ¡ tem |
| D2 | 25/11 | **MÃ©todo de cientista de dados:** medir antes, uma mudanÃ§a por vez, bateria com 3+ repetiÃ§Ãµes, sÃ³ fica o que ganhar acima da variaÃ§Ã£o | Erick: "como um cientista de dados faria?" |
| D3 | 25/11 | MÃ©trica principal: **tempo da tarefa inteira**. ProteÃ§Ãµes: **nota da bateria** e **tokens** nÃ£o podem piorar | Prioridade do Erick |
| D4 | 25/11 | **DivisÃ£o de trabalho (ideia A)** aprovada como direÃ§Ã£o: Opus decide e revisa; ajudantes rÃ¡pidos (Sonnet/Haiku) fazem o braÃ§al e devolvem sÃ³ o resumo. Entra aos poucos, comeÃ§ando por busca/leitura de cÃ³digo e rodar testes, cada passo validado na bateria | Maior ganho de velocidade; risco de qualidade medido |
| D5 | 25/11 | **Contrato de dados agora, modelo de ML depois** | NÃ£o hÃ¡ volume para treinar (â‰ˆ56 pedidos no Windows, quase nada no Mac). O que dÃ¡ para fazer hoje Ã© definir e gravar os parÃ¢metros que o ML vai usar |
| D6 | 25/11 | SeleÃ§Ã£o de memÃ³rias **sem IA generativa** no caminho da mensagem: busca por palavras (BM25) + semelhanÃ§a (embeddings) + recÃªncia + nÃ­vel | Milissegundos em vez de segundos; o Sonnet atual Ã© a base de comparaÃ§Ã£o |
| D7 | 25/11 | **Python fora do app** (analisar, treinar) e **TypeScript dentro do app** (rodar, via ONNX/transformers.js que jÃ¡ estÃ£o instalados). **Sem Rust por enquanto** | A lentidÃ£o estÃ¡ na espera pela API, nÃ£o em cÃ¡lculo local. Rust fica como exploraÃ§Ã£o futura com alvo medido (motor de busca do grafo via `napi-rs`, se as memÃ³rias passarem de dezenas de milhares) |
| D8 | 25/11 | Datas nas ligaÃ§Ãµes: **por memÃ³ria** (`created_at`, `updated_at` jÃ¡ existem + `last_used_at` novo), nÃ£o por linha. HistÃ³rico de versÃµes pelo `revision`/`supersedes_id` | Por linha exigiria rastrear cada ediÃ§Ã£o de texto. **Confirmar com o Erick** se o histÃ³rico por versÃ£o basta |
| D9 | 25/11 | **NÃ­veis de memÃ³ria** `fast` / `curto` / `mÃ©dio` / `longo`, calculados **por regra** (data + uso), **sem um modelo por nÃ­vel** | Um modelo por nÃ­vel = mais chamadas por mensagem = mais lento e caro. As IAs trabalham fora da conversa |
| D10 | 25/11 | **Busca que atravessa nÃ­veis:** a busca automÃ¡tica olha todos os nÃ­veis (nÃ­vel sÃ³ muda a prioridade); quando falta contexto, **o prÃ³prio agente da conversa** pede outro nÃ­vel por uma ferramenta "buscar memÃ³ria" | Nenhuma chamada extra Ã  IA no caso normal |
| D11 | 25/11 | **BibliotecÃ¡rio** = agente **novo**, responsÃ¡vel por nÃ­veis e hierarquias; **memorista e bibliotecÃ¡rio conferem o trabalho um do outro** | Pedido do Erick. Custo a controlar: a conferÃªncia roda nas passadas do dia, nÃ£o a cada mensagem |
| D12 | 25/11 | **Passadas durante o dia** (consolidar, mudar de nÃ­vel, juntar repetidas, aposentar velhas, resumir o longo prazo) | JÃ¡ existe um curador diÃ¡rio (`src/main/memoryCurator.ts`, a cada 24 h): evoluir, nÃ£o duplicar |
| D13 | 25/11 | **PrÃ©-carregamento** por probabilidade de transiÃ§Ã£o entre temas ("depois de A vem B"), contada no histÃ³rico. PrÃ©-carregar = **deixar pronto no app**, sÃ³ vai ao modelo quando a prÃ³xima mensagem confirma o tema | Enviar "por garantia" custa tokens em toda mensagem |
| D14 | 25/11 | Bibliotecas: no app **graphology** (grafo, PageRank), **MiniSearch** (palavras), **transformers.js** (semelhanÃ§a, jÃ¡ instalado); em Python, depois, **networkx**, **leidenalg**, **scikit-learn**, **LightGBM** (inclusive LambdaRank para ordenar), exportando por **skl2onnx/onnxmltools** | Erick aprovou |
| D15 | 25/11 | **Nada depende de pgvector** | O Postgres local do app nÃ£o tem a extensÃ£o; o Neon tem |
| D16 | 25/11 | **Banco na nuvem: Neon**, pela troca que o app jÃ¡ tem (`cloudTool.ts`). Sem script manual de populaÃ§Ã£o; `scripts/banco/conferir-nuvem.mjs` confere | A troca jÃ¡ cria o banco, migra, faz backup, copia e confere |
| D17 | 25/11 | Login com Google/Microsoft para guardar no Drive/OneDrive: **adiado** | O banco na nuvem resolve "nÃ£o perder contexto entre Mac e Windows". Drive exige revisÃ£o do Google, trata conflito entre PCs e precisa criptografar memÃ³rias com dados sensÃ­veis. Volta sÃ³ se a nuvem nÃ£o bastar |
| D18 | 25/11 | **Cofre antes da nuvem no Windows.** Hoje o espelho do cofre (`vaultMirror.ts`) grava no banco a chave junto dos segredos cifrados; na nuvem, quem acessa o Neon abre tudo. Proposta: chave derivada de uma **frase-senha do usuÃ¡rio** (Argon2id, libsodium), guardada em cada PC pelo `safeStorage` (Chaveiro/DPAPI); no banco sÃ³ o cifrado | Achado ao revisar o cofre. Mac estÃ¡ com cofre vazio, entÃ£o o Mac pode ligar a nuvem jÃ¡ |
| D19 | 25/11 | **Local Ã— nuvem:** nuvem como banco principal; local como rede de seguranÃ§a (backup diÃ¡rio da nuvem para o disco + diÃ¡rio de gravaÃ§Ã£o nas quedas, os dois jÃ¡ existem). **Sem** sincronizaÃ§Ã£o dos dois bancos inteiros nos dois sentidos | O Agent Code nÃ£o funciona sem internet (o modelo Ã© online), entÃ£o rÃ©plica local completa ganha pouco. Sincronizar dois bancos vivos gera conflito; se um dia precisar trabalhar offline de verdade, avaliar PowerSync ou ElectricSQL (semanas de trabalho). **Confirmado pelo Erick em 25/11** depois de ver que os dois jÃ¡ se comunicam (backup diÃ¡rio + diÃ¡rio de gravaÃ§Ã£o) |
| D20 | 25/11 | TLS da nuvem em `verify-full`, nÃ£o `require` | `require` cifra, mas nÃ£o confere se o servidor Ã© mesmo o Neon |
| D21 | 25/11 | SeguranÃ§a, bibliotecas propostas: **libsodium** (`sodium-native`: Argon2id + XChaCha20-Poly1305) para o cofre; **secretlint** (Node) ou **detect-secrets** (Python) para barrar senha/token em texto puro em memÃ³rias antes de gravar; `npm audit`/Snyk nas dependÃªncias | Pedido do Erick: "melhorar com bibliotecas de cybersecurity". Proposta, nÃ£o aprovada |
| D23 | 26/11 | **Memorista consolida, nÃ£o duplica.** Antes de criar, procura o grupo do assunto e atualiza a memÃ³ria existente (datas de criaÃ§Ã£o/atualizaÃ§Ã£o, D8). RepetiÃ§Ã£o e contradiÃ§Ã£o no acervo sÃ£o falha de gravaÃ§Ã£o, nÃ£o do seletor. Na avaliaÃ§Ã£o: repetidas = um conceito (trazer qualquer uma vale); contradiÃ§Ãµes entram as duas (o seletor deve trazer o conflito) | Erick, ao validar o gabarito do ambiente controlado (acervo de teste com 592 memÃ³rias, vÃ¡rias repetidas e contraditÃ³rias) |
| D24 | 26/11 | **Linha de base fixa para os algoritmos:** seletor de hoje (Sonnet) no ambiente controlado = nota 93%, ~60 mil tokens de entrada por mensagem, 4,9 s, 30% de estabilidade (seÃ§Ã£o 4c). Todo algoritmo novo Ã© comparado contra esses nÃºmeros, com tokens como mÃ©trica principal de custo | Erick: "esses 60k de tokens vÃ£o servir como parÃ¢metro para analisarmos apÃ³s os algoritmos estarem funcionando" |
| D22 | 25/11 | Pesquisa dos algoritmos de busca de memÃ³ria: ler os trabalhos que jÃ¡ fazem o que foi desenhado (ver seÃ§Ã£o 6) antes de escrever a spec | Pedido do Erick: "ver essas pesquisas dos algoritmos de busca" |
| D25 | 26/11 | **HistÃ³rico completo por versÃ£o** (confirma D8): cada alteraÃ§Ã£o de memÃ³ria vira uma versÃ£o nova com data e autor (memorista, bibliotecÃ¡rio, usuÃ¡rio); dÃ¡ para ver o que mudou e voltar atrÃ¡s. Hoje sÃ³ existem `created_at`, `updated_at` e `revision`, e o texto antigo Ã© sobrescrito | Erick, P7. Custo: sÃ³ espaÃ§o no banco, zero token |
| D26 | 26/11 | **Memorista grava, bibliotecÃ¡rio organiza.** Antes de gravar, a busca local sem IA entrega ao memorista as ~10 memÃ³rias mais parecidas (hoje ele sÃ³ vÃª 40 de 592, causa das repetidas) e ele complementa ou cria. O bibliotecÃ¡rio, **de 1 em 1 hora** (D28), monta nÃ­veis, grupos e ligaÃ§Ãµes e confere o que o memorista gravou. Os dois ficam fora do caminho da mensagem | Erick, P5 |
| D27 | 26/11 | **Busca por mensagem: poucas automÃ¡ticas + ferramenta.** Entram 3â€“5 memÃ³rias com nota alta e a lista de grupos; o agente usa `buscar memÃ³ria` quando faltar algo. **A estudar e medir** (corte, quantidade, grupos) contra D24 antes de fechar | Erick, P5: "opÃ§Ã£o 1, mas vamos estudar mais isso" |
| D28 | 26/11 | **BibliotecÃ¡rio de 1 em 1 hora** (nÃ£o 1Ã—/dia). **NÃ­veis:** por regra no inÃ­cio (D9); num segundo momento o bibliotecÃ¡rio faz a esquematizaÃ§Ã£o (nÃ­veis, temas, subtemas), fora da conversa, com a regra como conferÃªncia. Detalhe em `REGRAS-MEMORIA.md` | Erick, revisÃ£o do rascunho das regras |
| D29 | 26/11 | **LangChain.js como dependÃªncia do seletor de memÃ³rias** (pacotes `langchain`/`@langchain/core`/`@langchain/community` 1.x): busca combinada (RRF), MMR, peso do tempo (TimeWeighted), ParentDocument. Embeddings seguem locais (transformers.js). SÃ³ as partes **sem IA** (D6 continua: nada de MultiQuery/compressÃ£o por LLM). Medir contra D24 antes de entrar no app. Complementa D14 | Erick: "como dependÃªncia no seletor" (o agente tinha recomendado sÃ³ copiar as receitas) |
| D30 | 26/11 | **Estrutura da Ã¡rvore de memÃ³rias (Erick):** (1) **tema** delimitado pelo bibliotecÃ¡rio, que corta o que nÃ£o Ã© do tema; (2) dentro do tema, **um arquivo por nÃ­vel** â€” fast, curto, mÃ©dio, longo â€” e um de **observaÃ§Ãµes** (particularidades do tema); (3) se ainda precisar de IA para escolher: **Haiku** em observaÃ§Ãµes+fast, **Sonnet** em curto+mÃ©dio, **Opus** em mÃ©dio+longo; (4) dentro de cada arquivo, memÃ³rias **por data de modificaÃ§Ã£o**; (5) **catÃ¡logo** com criaÃ§Ã£o, modificaÃ§Ã£o, contexto e tema; (6) catÃ¡logo/estrutura de **correlaÃ§Ã£o entre temas**; (7) **ID interno** por memÃ³ria. VÃ©rtices e arestas do grafo se conectam a essa Ã¡rvore, com as bibliotecas de D14/D29. Detalhe em `GRAFO-BUSCA.md` | Erick, ao ajustar o desenho do grafo |
| D31 | 26/11 | **Onde entra o LangChain.js (ajusta D29):** dependÃªncia nas **tarefas do bibliotecÃ¡rio** (fora da conversa, de hora em hora) â€” cruzamento e anÃ¡lise das memÃ³rias: achar parecidas/repetidas (busca combinada palavras + sentido local), sugerir ligaÃ§Ãµes e correlaÃ§Ãµes entre temas, peso do tempo para os nÃ­veis. **NÃ£o** entra no caminho da mensagem nem faz as chamadas de IA (o app usa o Claude pelo login, sem chave de API; IA continua pelo caminho do app). Grafo segue com graphology/Louvain; catÃ¡logo com MiniSearch/banco | Erick: "se ele ajuda a encontrar as palavras, pode ser usado nas tarefas do bibliotecÃ¡rio para cruzamento e anÃ¡lise" |
| D32 | 26/11 | **Grafo em 3 camadas + tema da conversa.** (1) grafo de **temas** (ponto = tema; ligaÃ§Ã£o = correlaÃ§Ã£o com forÃ§a â€” Ã© o catÃ¡logo de correlaÃ§Ã£o; bibliotecÃ¡rio cria com LangChain + Louvain); (2) **Ã¡rvore fixa** dentro do tema (5 arquivos â†’ memÃ³rias por ID e data de modificaÃ§Ã£o); (3) grafo de **memÃ³rias** (contradiz/substitui/relacionada do memorista; parecida e usadas juntas do bibliotecÃ¡rio; PageRank espalha). CatÃ¡logo (MiniSearch) Ã© a porta de entrada. **Tema = genÃ©rico, nÃ­vel de projeto/assunto** (ex.: apura, plataforma, opti). Na conversa, o tema Ã© descoberto no comeÃ§o e **a conversa emenda nele**; sÃ³ troca quando o assunto muda claramente | Erick: "geralmente se eu tÃ´ falando de um assunto, eu devo emendar o restante nele. E Ã© um tema genÃ©ricoâ€¦ apura, plataforma, opti" |
| D33 | 26/11 | **MemÃ³rias gerais** (valem para tudo, nÃ£o sÃ£o de um projeto: idioma, custo em tokens, regras de visual) ficam num **tema geral** que entra **sÃ³ pelo grafo de temas**, quando estiver ligado forte ao tema da conversa â€” nÃ£o vai sempre. Ponto de atenÃ§Ã£o: memÃ³rias marcadas `sempre` (jÃ¡ vÃ£o em toda conversa hoje) continuam como estÃ£o atÃ© decisÃ£o contrÃ¡ria | Erick: "sÃ³ pelo grafo de temas" |
| D34 | 26/11 | **"Contexto" no catÃ¡logo = de onde a memÃ³ria veio:** a conversa e o projeto em que nasceu, mais o que estava sendo feito (ex.: "otimizando uma tela lenta do projeto X"). O banco jÃ¡ guarda `origin_conversation_id`/`origin_message_id`; falta o projeto e a frase do que se fazia | Erick, ao definir o catÃ¡logo |
| D35 | 26/11 | **ObservaÃ§Ãµes nÃ£o envelhecem:** ficam sempre no arquivo de observaÃ§Ãµes do tema; sÃ³ saem se substituÃ­das ou aposentadas pelo bibliotecÃ¡rio. **MÃ©dio prazo de propÃ³sito em dois modelos:** Sonnet (curto + mÃ©dio) e Opus (mÃ©dio + longo), para o Opus ter mais contexto quando chamado | Erick |
| D36 | 26/11 | **Caminho da mensagem aprovado:** (0) tema â€” MiniSearch + sentido sobre o perfil dos temas; mantÃ©m, troca sÃ³ com folga clara; (1) entram direto `sempre`, observaÃ§Ãµes e fast do tema; (2) busca no tema (curto/mÃ©dio/longo) pelo catÃ¡logo filtrado: MiniSearch (palavras, tolera erro) + transformers.js (sentido), juntados por RRF, peso curto > mÃ©dio > longo e recÃªncia por data de modificaÃ§Ã£o; (3) espalhar no grafo de memÃ³rias (PageRank personalizado, graphology); (4) temas ligados fortes (incl. geral) com peso menor; (5) decisÃ£o: atÃ© 8, corte relativo Ã  melhor nota, contradiz em par, substitui sÃ³ a vigente, resto pela ferramenta buscar memÃ³ria; (6) IA sÃ³ se a busca estiver insegura (confianÃ§a baixa), em degraus Haiku â†’ Sonnet â†’ Opus, parando no primeiro que resolver. O algoritmo olha todos os nÃ­veis de uma vez (ms); "parar" vale para a IA | Erick: "Aprovado" |
| D37 | 26/11 | **CatÃ¡logos aprovados.** Ficha da memÃ³ria: ID interno fixo, tema, nÃ­vel (fast/curto/mÃ©dio/longo/observaÃ§Ã£o), tÃ­tulo e gancho, contexto (D34), criaÃ§Ã£o, modificaÃ§Ã£o, Ãºltimo uso, vezes usada, versÃ£o, situaÃ§Ã£o (ativa/aposentada), sempre. Ficha do tema: nome, 1 linha, palavras caracterÃ­sticas, perfil de sentido (mÃ©dia das memÃ³rias). LigaÃ§Ã£o entre temas: tema A, tema B, forÃ§a 0â€“1, motivo (parecidas / usados juntos / definido pelo usuÃ¡rio), quem criou, quando. **Banco = fonte da verdade** (com versÃµes, D25); **arquivos de nÃ­vel gerados do banco** em ordem de modificaÃ§Ã£o; Ã­ndice MiniSearch + grafo montados na memÃ³ria do app e refeitos a cada passada do bibliotecÃ¡rio | Erick: "Aprovado" |
| D38 | 26/11 | **ImportÃ¢ncia 1â€“5 por memÃ³ria:** o memorista dÃ¡ a nota ao gravar (correÃ§Ã£o e decisÃ£o valem mais que detalhe); o bibliotecÃ¡rio ajusta depois pelo uso. Entra na nota da busca junto com relevÃ¢ncia e data (como no Generative Agents). Entra na ficha do catÃ¡logo (D37). O **resumo do longo prazo** pelo bibliotecÃ¡rio (D12, RAPTOR) segue previsto | Erick, ao revisar o desenho contra as pesquisas da seÃ§Ã£o 6 |
| D39 | 26/11 | **Visualizador dos grafos:** primeiro uma **pÃ¡gina separada** (abre no navegador, fora do app) mostrando o grafo das 592 memÃ³rias do ambiente de teste; vira tela do app depois que a estrutura estiver certa. Biblioteca: **Sigma.js** (mesma famÃ­lia do graphology) | Erick: "construir um frontend de visualizaÃ§Ã£o dos grafos" |
| D40 | 26/11 | **ConferÃªncia das bibliotecas:** no desenho atual entram graphology, graphology-metrics (PageRank), Louvain, MiniSearch, transformers.js (jÃ¡ instalado) e LangChain.js (bibliotecÃ¡rio). As de Python de D14 (networkx, leidenalg, scikit-learn, LightGBM, skl2onnx) ficam para a **peÃ§a 8** (aprender com o uso, com volume) â€” nÃ£o foram esquecidas | Erick pediu para reler as especificaÃ§Ãµes e verificar |
| D41 | 26/11 | **Meta dupla de acerto** (ajusta Â§1 da spec): busca sem IA com alvo inicial **â‰¥ 75%**; com os degraus de IA (sÃ³ quando a busca fica insegura) **â‰¥ 90%**, gastando em mÃ©dia **â‰¤ 15 mil tokens** por mensagem (hoje ~60 mil) | O melhor sem IA atÃ© agora Ã© 63%; â‰¥ 90% sem IA travaria a entrega |
| D42 | 26/11 | **Data da memÃ³ria vem do banco** (criaÃ§Ã£o, modificaÃ§Ã£o, Ãºltimo uso); a data escrita no texto sÃ³ vale como reserva quando o banco nÃ£o tem (acervo de teste) | No visualizador, 509 de 592 caÃ­ram em longo por falta de data no texto |
| D43 | 26/11 | **O memorista grava no cabeÃ§alho de cada memÃ³ria a data de criaÃ§Ã£o, a de modificaÃ§Ã£o e o tema**, para o bibliotecÃ¡rio harmonizar sem adivinhar pela pasta. Os **arquivos `.md` seguem sendo a memÃ³ria** (com cabeÃ§alho completo) e o banco guarda uma cÃ³pia desses campos para a busca; arquivos por nÃ­vel sÃ£o uma visÃ£o gerada, sem substituir os atuais (resolve o ponto 3 da revisÃ£o) | Erick: "o memorista precisa passar a gravar datas e colocar o tema da memÃ³ria para que seja mais fÃ¡cil harmonizar" |
| D44 | 26/11 | **Modelo de sentido (transformers.js) medido antes de entrar:** RAM e tempo da 1Âª carga no Mac de 8 GB; se pesar, carrega sÃ³ quando a 1Âª busca precisar | Mac com 8 GB e uso alto de memÃ³ria |
| D45 | 26/11 | **Regra explÃ­cita + teste:** nenhum valor do cofre no Ã­ndice de busca, no grafo, nos arquivos gerados, no visualizador ou nos logs; um teste falha se aparecer | A spec nova nÃ£o repetia a regra do REGISTRO Â§5 |
| D46 | 26/11 | **Plano de volta:** a busca nova fica atrÃ¡s de uma opÃ§Ã£o em ConfiguraÃ§Ãµes; se der erro ou passar de **1 s**, aquela mensagem usa o seletor de hoje (Sonnet), sem travar | Entrega sem risco para o uso diÃ¡rio |
| D47 | 26/11 | **Aprovado pelo Erick em 27/11: tema como peso, nÃ£o como filtro** na etapa 2 (ajusta D36). Procurar no acervo todo e dar vantagem ao tema (Ã—1,25) e aos ligados (Ã—1,1), com piso de sentido 0,55 e corte relativo 0,75 | Acervo caÃ³tico (Â§4d): filtro 32â€“42%, peso 49% nos dois acervos; o filtro zerava pedidos com dois assuntos e regras gerais |
| D48 | 27/11 | **Aprovado pelo Erick em 27/11 (inclui o bibliotecÃ¡rio completar as memÃ³rias antigas): layout novo das memÃ³rias** â€” o memorista grava no cabeÃ§alho `tema`, `gatilhos` (3â€“6 jeitos de o usuÃ¡rio pedir, com as palavras dele) e `termos`, alÃ©m das datas (D43). A busca usa os gatilhos para escolher candidatas; a IA de retaguarda decide na dÃºvida | Pedidos reais (Â§4e): retaguarda 75% â†’ 79%, achou quando precisava 62% â†’ 70%, mesmos 3,2 mil tokens, 2,8 s |
| D49 | 27/11 | **MemÃ³ria completa sempre guardada, lida sob demanda (ajusta D48).** O cabeÃ§alho (tema, gatilhos, termos, datas) serve para achar; o corpo completo da memÃ³ria continua inteiro no arquivo, nunca resumido nem cortado pelo layout novo. A busca e a IA de retaguarda podem decidir sÃ³ pelo cabeÃ§alho; quando o agente precisar do detalhe, lÃª a memÃ³ria completa (ferramenta buscar memÃ³ria, D10) | Erick: "precisamos de um campo completo da memÃ³ria. Ele pode atÃ© nÃ£o ler de inÃ­cio se for conveniente e, caso seja necessÃ¡rio, ler aÃ­ sim a documentaÃ§Ã£o da memÃ³ria" |
| D50 | 27/11 | **Memorista e bibliotecÃ¡rio construÃ­dos (decisÃµes de implementaÃ§Ã£o).** (1) LigaÃ§Ãµes (`contradiz`, `relacionadas`, `substitui`) ficam no **cabeÃ§alho do arquivo**, nÃ£o numa tabela nova: o arquivo jÃ¡ Ã© a memÃ³ria (D43) e a busca lÃª de lÃ¡. (2) **HistÃ³rico por versÃ£o (D25)** jÃ¡ existe na tabela de propostas (cada versÃ£o aplicada guarda corpo, autor e data); a tabela `memory_versions` fica para quando houver tela de "voltar atrÃ¡s". (3) Parecidas do memorista **sÃ³ por palavras** (MiniSearch): ms e zero RAM; o sentido local entra no bibliotecÃ¡rio, que roda fora da conversa. (4) BibliotecÃ¡rio com **agenda prÃ³pria** de 1 h (nÃ£o reaproveita o curador diÃ¡rio, que sÃ³ roda fora da cÃ³pia de teste e faz outra coisa). (5) ComeÃ§a em **simulaÃ§Ã£o** (relatÃ³rio em `<dados do app>/bibliotecario/ultima-passada.md`); "Organizar de verdade" em ConfiguraÃ§Ãµes. (6) Repetida = mesmo tema e sentido â‰¥ 0,95; a mais nova fica, absorve o texto da outra e a outra Ã© aposentada (nunca apagada). (7) IA: um lote de atÃ© 10 memÃ³rias por passada, resposta conferida por cÃ³digo; LangChain.js **nÃ£o entrou** (D31): o que ele faria (parecidas) o sentido local + grafo jÃ¡ fazem | Erick: "deixar o memorista e o bibliotecÃ¡rio prontos" |
| D51 | 27/11 | **DESCARTADO em 27/11 (cÃ³digo desfeito, nada publicado).** Motivo: o Erick queria sÃ³ "clicar e entrar com Google", mas qualquer login Google exige registrar o app no Google Cloud (ID do cliente) â€” pelo usuÃ¡rio ou pelo dono, embutido no build; nenhum dos dois serviu. D17 volta a valer (adiado). Proposta que tinha sido feita: **login com Google sÃ³ para skills.** Escopos `openid email` + `drive.appdata` (pasta oculta do app: ele sÃ³ vÃª o que gravou, o que dispensa a revisÃ£o pesada do Google). BotÃµes explÃ­citos "Enviar minhas skills" / "Trazer skills" (pacote Ãºnico em `skills-bundle.json`); trazer nunca sobrescreve skill existente; atalhos do app ficam de fora. Cliente OAuth Ã© do usuÃ¡rio (colado em ConfiguraÃ§Ãµes â€º Dados), cliente e tokens cifrados pelo `safeStorage`. MemÃ³rias **continuam fora** (vÃ£o pelo Neon; conflito entre PCs e cifragem seguem os motivos de D17). CÃ³digo: `src/main/google/` | Erick: "o que for interessante e rÃ¡pido" |
| D52 | 27/11 | **A busca nova de memÃ³rias (grafo + IA de retaguarda) NÃƒO estÃ¡ boa ainda e nÃ£o entra no app** atÃ© passar nas validaÃ§Ãµes. Continuar validando: acervo de 592 (Â§4g: 56%/61%), pedidos reais do Mac (Â§4e: 79%), caso do Yann (P45: retaguarda ficou com 0 e perdeu as Ãºteis). AtÃ© lÃ¡ o app segue com a escolha de hoje (Sonnet), que neste caso acertou. CritÃ©rio para entrar continua D41 (â‰¥ 90% com IA, â‰¥ 75% sem IA) medido em mais de um acervo | Erick: "precisamos ainda dar continuidade Ã s validaÃ§Ãµes do novo modelo de busca. NÃ£o estÃ¡ bom ainda" |
| D53 | 27/11 | **ImportaÃ§Ã£o do Agent Code original para a Homol** (manual e automÃ¡tica, 30 min): leitura por cÃ³pia do banco (sÃ³-leitura), conversas novas entram, atualizaÃ§Ã£o sÃ³ se intocada na Homol (revisÃ£o), memÃ³rias usadas (`context_turn.memories_json`) vÃªm junto sem duplicar; a separaÃ§Ã£o por tema fica com o bibliotecÃ¡rio. Homol com atualizaÃ§Ã£o sÃ³ manual (feed privado = 404). FumaÃ§a no banco real: 8 conversas, 99 de 100 memÃ³rias jÃ¡ existiam, 0 duplicadas | Erick: "importaÃ§Ã£o automÃ¡ticaâ€¦ analisar as memÃ³rias referenciadas e fazer a separaÃ§Ã£o" |
| D54 | 27/11 | **Validar a base antes da Ã¡rvore de decisÃ£o.** O cÃ³digo da Ã¡rvore existe (`orquestracao/arvore.ts`, `scripts/arvore/`, commit `7ac03250`), mas NÃƒO foi treinado nem validado: os acervos com gabarito do Windows (592, caÃ³tico) estÃ£o no formato antigo (sem gatilhos, tema, datas, importÃ¢ncia), e treinar neles ensinaria a Ã¡rvore a ignorar justamente o que o memorista/bibliotecÃ¡rio novos gravam. Ordem: (1) ligar o bibliotecÃ¡rio na Homol e conferir o que ele grava; medir o memorista no uso real; (2) gabarito no formato novo (pedidos reais da Homol, rÃ³tulo do Erick ou do Opus conferido â€” custo avisado antes); (3) sÃ³ entÃ£o treinar e validar contra o Sonnet (D24) e as metas (D41) | Erick: "VocÃª testou com a nova estrutura do memorista e bibliotecÃ¡rio? â€¦ A gente nÃ£o validou nada" |
| D55 | 27/11 | **Bibliotecas da Ã¡rvore (ajusta D14):** scikit-learn (Ã¡rvore rasa) exportada como **JSON de regras** lido pelo app â€” legÃ­vel e sem dependÃªncia nova. LightGBM/LambdaRank e exportaÃ§Ã£o ONNX (skl2onnx + onnxruntime) sÃ³ se a Ã¡rvore simples nÃ£o bastar | Erick escolheu |
| D56 | 27/11 | **Ãrvore das memÃ³rias: organiza, resume e guia a IA â€” NÃƒO filtra a busca** (ajusta o desenho aprovado em 27/11 e D36). Experimento 1 (`scripts/arvore/experimento-descida.ts`, 0 tokens; tema â†’ subtemas por Louvain atÃ© ramos de ~15): seguindo 2 ramos, a memÃ³ria certa ficou FORA do caminho em 77% (acervo 592), 38% e 54% (caÃ³tico s7/s11); com 3 ramos, 48%/37%/43%. Olhando o acervo todo, com o MESMO nÃºmero de candidatas, acha bem mais (592: 48% Ã— 23% com 2 ramos). Logo: busca achatada (acervo todo, matemÃ¡tica: palavras, tema, data, descriÃ§Ã£o/gatilhos, + reordenador local sem tokens), nota do ramo como mais uma pista, IA sÃ³ na dÃºvida; LightGBM (D14) quando houver rÃ³tulos (D54). Achado: mesmo achatada, sÃ³ por sentido acha 48% (592, N=26) â€” o gargalo Ã© a combinaÃ§Ã£o matemÃ¡tica, nÃ£o a estrutura | Erick: "os modelos matemÃ¡ticosâ€¦ Ã© pra economizar IA e fazer por aproximaÃ§Ã£o de palavras, tema, data e descriÃ§Ã£o; depois, se necessÃ¡rio, IA" |
| D57 | 27/11 | **Experimento 2 (sinais, 0 tokens, busca achatada; certa nas 8 primeiras):** Matheus/592: palavras 71% > sentido+palavras 68% > sentido 35%; caÃ³tico s7/s11: sentido+palavras 82%/89% (melhor); Erick uso real (gabarito aproximado = escolha do Sonnet, 96 pedidos): 15â€“19% em tudo (mede distÃ¢ncia ao Sonnet, que traz extras). Tema e nÃ­vel/data/importÃ¢ncia quase nÃ£o mudam a ordem (servem para organizar/desempatar); descriÃ§Ã£o ajuda no sintÃ©tico e atrapalha no real. **O elo fraco Ã© o modelo de sentido local** (35% no real Ã— ~70% no sintÃ©tico). PrÃ³ximo: modelo de sentido mais forte em portuguÃªs e/ou reordenador local (sem tokens), medindo RAM/tempo (D44, P35) | `scripts/arvore/experimento-sinais.ts`, `casos-do-uso-real.mjs` |
| D58 | 27/11 | **Modelo de sentido local: trocar para `Xenova/multilingual-e5-small`** (com prefixos "query:"/"passage:"). Experimento 3 (`scripts/arvore/experimento-modelos.ts`, 0 tokens): no acervo real do Matheus (592), sentido sozinho 35% â†’ 61% (8 primeiras) e 45% â†’ 81% (20); com palavras 68% â†’ 74% e 77% â†’ 87%; mesma RAM do atual (+~1,2 GB no processo, qualquer modelo) e 26 ms por busca. mpnet-base: +2 GB e 2â€“3Ã— mais lento, ganho menor â€” descartado. No sintÃ©tico, sentido melhora (69% â†’ 81%) e sentido+palavras cai um pouco (89% â†’ 83%): vale o real. AtenÃ§Ã£o registrada: ~1,2 GB de RAM do processo de busca/vetores pesa no Mac de 8 GB (D44) â€” carregar sÃ³ quando precisar. Implementar com troca do cache de vetores (o modelo entra na chave). **NÃ£o trocar sozinho:** o bibliotecÃ¡rio (ligado por padrÃ£o desde 27/11) usa limites de cosseno calibrados no MiniLM â€” repetida â‰¥ 0,95, tema â‰¥ 0,40 com folga 0,04, "parecida" â‰¥ 0,55 â€” e o e5 comprime as notas para cima (sem relaÃ§Ã£o â‰ˆ 0,7â€“0,8); a troca vem JUNTO com a recalibraÃ§Ã£o desses limites, medida nos acervos com gabarito | P35/M4 fechados com dado |

## 3. Desenho atual (aprovado em partes, spec ainda nÃ£o escrita)

1. **Contrato de dados:** tempo de cada ida ao modelo e de cada ferramenta; uso de cada memÃ³ria (`memory_usage`), `last_used_at`, `use_count`. Campos em `BANCO.md`.
2. **Arquivo de regras da memÃ³ria:** como a IA (memorista) parametriza cada memÃ³ria ao gravar â€” nÃ­vel, tema, ligaÃ§Ãµes. BibliotecÃ¡rio segue o mesmo arquivo. **Rascunho em `REGRAS-MEMORIA.md` (26/11).**
3. **Memorista + bibliotecÃ¡rio** com conferÃªncia mÃºtua nas passadas do dia.
4. **NÃ­veis por regra** + **busca rÃ¡pida** ponderada por recÃªncia e nÃ­vel + ferramenta "buscar memÃ³ria".
5. **Grafo** (memÃ³ria = ponto; ligaÃ§Ãµes por semelhanÃ§a, co-uso, projeto, substituiÃ§Ã£o) e **hierarquia** (tema â†’ subtema â†’ memÃ³ria), com busca que desce sÃ³ pelos ramos certos.
6. **PrÃ©-carregamento** pelos vizinhos provÃ¡veis.
7. **Medir** contra o Sonnet atual na bateria (3 repetiÃ§Ãµes) antes de trocar.
8. **Depois, com volume:** modelos treinados em Python (Ã¡rvore de decisÃ£o para "entra ou nÃ£o", LambdaRank para ordenar) rodando via ONNX.

Cuidado registrado: com as **14â€“17 memÃ³rias** de hoje, hierarquia nÃ£o ganha de busca simples. Ela compensa a partir de centenas.

## 4. PendÃªncias

| # | O quÃª | Quando | SituaÃ§Ã£o |
|---|---|---|---|
| P1 | Criar o banco no Neon e ligar a nuvem no Mac ("manter este PC"); rodar `conferir-nuvem.mjs` | 25/11 (Erick) | âœ… Nuvem ligada no Mac em 26/11 (38 tabelas conferidas, backup antes). Falta rodar o `conferir-nuvem.mjs` |
| P2 | No Windows, ligar a mesma nuvem escolhendo **"manter a nuvem"**. P14 feito: antes, `git pull` e criar a frase-senha em ConfiguraÃ§Ãµes â€º Dados â€º Cofre | 26/11 | Aberto |
| P3 | Conferir na 1Âª vez: Neon deixa criar o banco `agent-code`? Sem internet, o que acontece? LatÃªncia de gravaÃ§Ã£o | 26/11 | Aberto |
| P4 | Usar o app no Mac para juntar dados reais | a partir de 25/11 | Aberto |
| P5 | Conversa longa sobre a **busca de memÃ³rias** e a divisÃ£o memorista Ã— bibliotecÃ¡rio (Erick pediu) | antes da spec | âœ… D26; busca em D27 (a estudar) |
| P6 | Aprofundar o **memorista atual** (o que grava, quando, quanto custa) â€” Erick ainda nÃ£o conhece | antes da spec | âœ… 26/11: roda no fim do turno apÃ³s filtro sem IA, cooldown 60 s, atÃ© 3 gravaÃ§Ãµes, vÃª sÃ³ 40 memÃ³rias; curador diÃ¡rio sÃ³ correÃ§Ãµes |
| P7 | Confirmar D8 (datas por memÃ³ria + histÃ³rico por versÃ£o) | antes da spec | âœ… D25 |
| P8 | Escrever a spec e revisar com o Erick | depois de P5â€“P7 | âœ… Revisada em 26/11 (noite): decisÃµes D41â€“D46 aplicadas em `docs/superpowers/specs/2026-11-26-orquestracao-memorias-design.md` |
| P9 | MediÃ§Ãµes que faltam: quebra dos ~47 mil tokens fixos por bloco; ligar o rea no meio e ver se o cache Ã© refeito | antes de mexer no contexto | Aberto |
| P10 | Levar Ã  versÃ£o Windows os enxugamentos feitos no Mac | 26/11 | Aberto (jÃ¡ estava no `MEMORIA-E-PENDENCIAS.md`) |
| P11 | `.dmg` leva as skills pessoais do Mac (`.seed-skills`, 13). NÃ£o compartilhar sem tirar | sempre | Aviso |
| P12 | Login Google/Microsoft (D17) | sÃ³ se a nuvem nÃ£o bastar | Adiado |
| P13 | Rust: motor de busca do grafo (D7) | sÃ³ com gargalo medido | Adiado |
| P14 | Corrigir o cofre para a nuvem (D18): frase-senha; nada da chave no banco | antes de P2 | âœ… Feito 26/11 (Mac): `vaultPassphrase.ts` â€” scrypt do Node (memÃ³ria-dura, sem dependÃªncia nativa) em vez do Argon2id/libsodium; nuvem sem frase = cofre sÃ³ no PC (e a cÃ³pia antiga em claro sai do banco); com frase = vai embrulhado e abre em outro PC; tela em ConfiguraÃ§Ãµes â€º Dados â€º Cofre. Testado sÃ³ em testes automÃ¡ticos |
| P15 | Erick confirmar o modelo local Ã— nuvem (D19) | 25/11 | âœ… Feito: confirmado |
| P16 | Pesquisa dos algoritmos de busca de memÃ³ria, com links e o que aproveitar de cada (D22) | antes da spec | â— Parcial 26/11: desenho conferido contra a seÃ§Ã£o 6 (HippoRAG, GraphRAG, MemGPT, Zep, A-MEM batem; importÃ¢ncia do Generative Agents virou D38; resumo do longo prazo/RAPTOR segue em D12). Faltam os links |
| P17 | Conferir no Windows se o cofre tem segredos (ConfiguraÃ§Ãµes â†’ Cofre) | 26/11 | Aberto |
| P18 | **Monitoramento antes Ã— depois** (pedido do Erick): toda mudanÃ§a da orquestraÃ§Ã£o precisa mostrar se mudou algo. Fase 1: linha de base com 3 mensagens fixas no app de teste **antes** de ligar a nuvem e as mesmas **depois**, lidas do `turn-timing` do `sessions.log`. Fase 2: relatÃ³rio automÃ¡tico (`turn-timing` + `llm_calls` + `conversation_turn_time`) por dia e por mudanÃ§a. Fase 3: tela no app | 25/11 em diante | Aberto |

| P19 | **Ambiente controlado** (`%USERPROFILE%\agent-code-ambiente`, fora do repo): acervo de teste com 592 memÃ³rias de outro usuÃ¡rio, 20 casos com gabarito, avaliador `scripts/medicoes/avaliar-escolha-memorias.ts` (Sonnet Ã— Haiku Ã— busca sem IA). 1Âº teste: escolha de memÃ³rias. 2Âº teste (D23): uma passada de consolidaÃ§Ã£o no acervo e a escolha de novo, para medir quanto o memorista inteligente ajuda | 26/11 | âœ… Montado e medido (ver 4c). PrÃ³ximo: algoritmos de busca contra a linha de base |
| P20 | **Ontem Ã— hoje no app real (Windows):** rodar a mesma bateria de 25/11 (oi-2x e pergunta-codigo, 592 memÃ³rias, 3 repetiÃ§Ãµes) no cÃ³digo de hoje (seletor Sonnet + escolha em paralelo) e comparar tempo atÃ© o 1Âº texto e tokens | 26/11 | âœ… Medido (rodada 2026-11-26-16-47-hoje-sonnet): 1Âº texto oi 17,4â†’7,2 s; 2Âª msg 12,8â†’5,3 s; cÃ³digo 16,7â†’6,6 s; tokens/tarefa 167kâ†’153k; nota 100%. AtenÃ§Ã£o: ~2 s do ganho vÃªm da bateria sem os hooks pessoais (subida do CLI 2,5â†’0,2 s), o que nÃ£o vale no uso real |
| P21 | **Algoritmos de busca, sem IA (D6):** busca local (palavras + sentido + recÃªncia) â†’ nÃ­veis â†’ grafo/hierarquia; quantas entram por mensagem (3/5/8, D27); comparar contra a linha de base D24. *(A ideia anterior, "prÃ©-filtro que manda 30â€“50 candidatas ao Sonnet", foi descartada pelo Erick: fora do escopo)* | 26/11 | â— 26/11: busca local na lista solta medida (atÃ© 8 = 63%, MMR piorou). **Parado por decisÃ£o do Erick:** foco agora Ã© construir a estrutura (grafo, decisÃ£o, busca â€” D30â€“D40), nÃ£o testar a lista solta |
| P22 | Comparativo diÃ¡rio (principal Ã— teste) sÃ³ dÃ¡ veredito com 20+ pedidos dos dois lados (antes marcava 'teste melhor âˆ’100%' com 0 pedidos). Para valer, usar o app de teste no dia a dia | 26/11 | âœ… Corrigido o veredito; uso do app de teste pendente |
| P23 | **Busca no grafo + 1Âª passada do bibliotecÃ¡rio** (F2 + prÃ©via da F3) | 26â€“27/11 | â— ConstruÃ­do e medido no Mac com acervo de mentira, acervo caÃ³tico (600) e **81 pedidos reais** (Â§4dâ€“4f). Com IA de retaguarda e layout novo: 79% com 3,2 mil tokens/mensagem (Sonnet hoje: 43% com 7,7 mil). **27/11, acervo de 592 (Â§4g):** 61% sem IA, 56% com retaguarda (Sonnet 93%): cortes fixos apertados demais â†’ P39. Falta a meta de 90% |
| P24 | **Visualizador dos grafos** (D39): pÃ¡gina separada em `%USERPROFILE%\agent-code-ambiente\visualizador\index.html`, cÃ³digo em `scripts/visualizador-grafo/` (graphology + sigma). Vira tela do app depois da estrutura pronta | 26/11 | âœ… PÃ¡gina feita (33 temas, 62 ligaÃ§Ãµes entre temas, 731 entre memÃ³rias); tela no app em aberto |
| P25 | **SuÃ­te completa de testes pesa na RAM** (13 processos, >40 min, RAM a 88%): rodar com `--maxWorkers=2` ou sÃ³ os testes das partes mudadas antes de subir | sempre | Aviso |
| P26 | Quadro do app principal: decisÃµes do Erick pendentes â€” rever o prÃ©-aquecer do CLI (ADR-0001) e os 3 cartÃµes do Codenotch (o gancho voltou ao `~/.claude/settings.json`). Os outros 10 cartÃµes "a fazer" jÃ¡ estÃ£o feitos e podem ser arrastados para concluÃ­do | quando der | Aberto |
| P27 | Limpar as pastas de teste do instalador Homol neste PC (`%APPDATA%\agent-code-homol` etc.) | opcional | Aberto |
| P28 | **Checklist do trabalho sem o acervo de teste** (Mac): revisÃ£o da spec, acervo fictÃ­cio, banco, memorista revisado (modelo rodando de ponta a ponta), construÃ§Ã£o do bibliotecÃ¡rio, busca no grafo e visualizador â€” `docs/superpowers/specs/2026-11-26-orquestracao-memorias-design.md` Â§11. O que depende do acervo ficou no grupo H | 26/11 | â— 27/11: A, B, D3â€“D7, E (quase todo) e F feitos. Abertos: C (banco), D2/D8 (P41), E6/E8/E9 (P42), G (visualizador) |
| P29 | **Acervo de teste ficou no Windows** (`%USERPROFILE%\agent-code-ambiente`: 592 memÃ³rias, 20 casos, vetores, visualizador). Copiar para `~/agent-code-ambiente` no Mac para medir aqui, ou medir no Windows (grupo H do Â§11) | quando estiver no Windows | â— 27/11: medido no Windows (Â§4g), sem copiar para o Mac. Falta medir de novo depois de P39 e com gatilhos nas 592 |
| P30 | **Agent Code lento no uso real** (Erick, 26/11): na conversa normal, cada pedido fazia **60â€“70 aÃ§Ãµes** e demorava muito para desenvolver. A anÃ¡lise agora mostra aÃ§Ãµes por pedido e por tipo (`scripts/analise-conversas`, seÃ§Ãµes "AÃ§Ãµes por pedido" e "De onde vÃªm as aÃ§Ãµes"). Rodar `node scripts/analise-conversas/analisar.mjs` no Windows, achar o tipo que domina e cortar, medindo antes Ã— depois. Suspeitas (nÃ£o confirmadas): TaskCreate/TaskUpdate a cada passo, releitura de documentos grandes, testes depois de cada mudanÃ§a. AtÃ© lÃ¡, desenvolvimento pesado no Claude Code direto | prÃ³xima vez no Windows | Aberto |
| P31 | Saber **qual app** foi usado no dia (principal 0.1.185 congelado, Homol 0.1.192 ou Mac): o principal nÃ£o tem nenhuma das melhorias, e isso muda a leitura de P30 | junto com P30 | Aberto |
| P32 | **Decidir D47** (tema como peso, nÃ£o como filtro) e **D48** (layout novo: tema, gatilhos, termos, datas gravados pelo memorista) | prÃ³xima conversa | âœ… 27/11: as duas aprovadas |
| P33 | **Conferir o gabarito dos pedidos reais** (`~/agent-code-ambiente-real/revisao.md`, M1) | antes de confiar na nota | Aberto |
| P34 | AvaliaÃ§Ã£o com conversas inteiras e repetiÃ§Ãµes + juiz (M2, M3) | depois de P33 | Aberto |
| P35 | Modelo de sentido mais novo, com RAM e 1Âª carga medidas (M4, D44) | sem custo de tokens | Aberto |
| P36 | Degraus Haiku â†’ Sonnet e escolha em paralelo com o envio (M5, M6) | para reduzir o tempo | Aberto |
| P37 | Implementar no app: memorista grava o layout novo (D48/F4), bibliotecÃ¡rio completa gatilhos das memÃ³rias antigas, busca nova atrÃ¡s de opÃ§Ã£o (F6) | depois de P32 | â— 27/11 (commit `5c21cf2`): memorista e bibliotecÃ¡rio feitos e vistos no app real (D50). Falta a busca nova atrÃ¡s de opÃ§Ã£o com volta ao Sonnet (F6/D46) |
| P38 | BibliotecÃ¡rio: lista de **pastas genÃ©ricas** (ex.: `projetos`), que nÃ£o sÃ£o tema; hoje ele chega a mandar memÃ³ria para lÃ¡ (visto na fumaÃ§a) | antes de ligar de verdade | âœ… 27/11 (`456e0c3`): lista `PASTAS_GENERICAS` (projetos, outros, diversos, notasâ€¦). Junto: memÃ³ria **importada** de arquivo tinha `created_at` = hora da importaÃ§Ã£o; agora a data vem do arquivo e, sem data confiÃ¡vel, o bibliotecÃ¡rio nÃ£o escreve |
| P39 | **Calibrar os cortes da busca por acervo** em vez de nÃºmeros fixos (Â§4g: 0,55/0,75 do acervo de mentira cortam demais no de 592). Fora do app, com scikit-learn (regressÃ£o logÃ­stica sobre as notas), gerando um arquivo pequeno que o app lÃª | antes de medir a busca de novo | Aberto |
| P40 | Erick lÃª o relatÃ³rio do bibliotecÃ¡rio em simulaÃ§Ã£o (`<dados do app>\bibliotecario\ultima-passada.md`) e decide ligar "Organizar de verdade" (ConfiguraÃ§Ãµes â€º Memorista) | depois de P38 | â— 27/11: relatÃ³rio lido na Homol real (146 memÃ³rias): datas em 132, gatilhos em 126 (~13 h, ~65 mil tokens), 1 tema duvidoso (`apura-logoâ€¦` â†’ assinaturas-2d), 0 repetidas. Falta o Erick ligar |
| P41 | Memorista: conferir falhas (gate do TypeSafe, cooldown, limite da conta, reserva GPT) e custo por turno antes Ã— depois (spec Â§11 D2, D8) | quando der | Aberto |
| P42 | Tabela de uso das memÃ³rias (`memory_usage`, grupo C da spec): base de `usadas_juntas`, dos nÃ­veis por uso e da importÃ¢ncia ajustada pelo uso (E6, E8). Arquivos por nÃ­vel (E9) depois | depois de P40 | Aberto |
| P44 | **Curador diÃ¡rio roda no principal e na Homol** sobre as mesmas conversas de `~\.claude` (curadoria em dobro; visto no comparativo de 27/11). Decidir: desligar na Homol (o memorista novo cobre) ou separar por app | quando der | Aberto |
| P45 | **Caso real do Yann (27/11, 0.1.184 original):** "projeto de workspace para a equipe, baseado no agent code" trouxe 10 memÃ³rias sem relaÃ§Ã£o = exatamente o top 10 da **busca por palavras** (plano B quando a IA nÃ£o decide). Mesma mensagem nas 219 memÃ³rias dele: palavras 10 lixo; **Sonnet (0.1.193) 12, com sentido** (25,9 mil tokens); grafo sem IA 8 misturadas; **grafo + retaguarda 0** (quieta demais: perdeu `meu-humano`, marca 2D, Nexos). AÃ§Ãµes: (a) Yann na Homol; (b) plano B por palavras nÃ£o mandar nada quando a nota Ã© baixa e espalhada; (c) caso entra na calibraÃ§Ã£o (P39) | â€” | Aberto |
| P46 | **BibliotecÃ¡rio: temas duplicados por nome de pasta** (acervo do Yann: `plataforma-2d` Ã— `2d-plataforma`, `2d-hub` Ã— `hub`). Hoje ele compara memÃ³ria com memÃ³ria, nÃ£o pasta com pasta: sugerir juntar temas parecidos (perfil de sentido + nome) | antes de ligar no acervo do Yann | âœ… 27/11 (`f3674874`): sugestÃ£o no relatÃ³rio ("Temas que parecem o mesmo â€” juntar?"), sÃ³ nome em outra ordem ou com prefixo genÃ©rico a mais + sentido â‰¥ 0,6. Yann: acha os 2 pares; Homol do Erick: nenhum falso. Juntar continua decisÃ£o do usuÃ¡rio |
| P52 | **Neon: juntar antes de trocar.** No Neon sÃ³ estÃ¡ o Mac (0.1.191; 20 memÃ³rias do curador â€” medstone 14, agent-code 4, eleicoes 1, 1 solta; 2 conversas). A troca do app escolhe um lado e substitui o outro (com backup). Trazer as do Mac para a Homol sem duplicar â†’ Homol "manter este PC" â†’ Mac "manter a nuvem" | prÃ³xima | Aberto |
| P53 | **MemÃ³rias do Yann (219) para teste**, sem as pessoais. Triagem iniciada: tipos = conhecimento 71, decisÃ£o 63, infra 40, correÃ§Ã£o 29, feedback 15, preferÃªncia 1 (nenhuma `type: user`); pessoais provÃ¡veis: `compartilhado/meu-humano`, `pasta-pessoal-yann`, `pedido-ao-matheus`, caminhos do PC dele (9), `docker-vhdx-antigo-wsl`; "senha/token" deu muito falso positivo (token de design) â€” conferir valor de verdade. Destino a decidir: instÃ¢ncia de teste isolada (recomendado) Ã— Homol Ã— Neon | antes de testar | â— Triagem |
| P54 | **Trocar a senha do Neon** (`agent-code_owner`): a string de conexÃ£o foi colada no chat em 27/11 | Erick | Aberto |
| P55 | Trocar o modelo de sentido para o **multilingual-e5-small** junto com a recalibraÃ§Ã£o dos limites de cosseno (bibliotecÃ¡rio: repetida 0,95, tema 0,40/0,04, parecida 0,55; busca: pisos) â€” D58 | depois da 1Âª passada validada | Aberto |
| P56 | **Ãrvore das memÃ³rias** (D56): tema â†’ subtemas por Louvain, nomes (palavras tÃ­picas; Haiku sÃ³ nos sem nome claro), resumos, IDs estÃ¡veis, caminho no cabeÃ§alho, `arvore.json`, visualizador; usada para organizar, guiar a IA e a ferramenta "buscar memÃ³ria" â€” nÃ£o como filtro. Depois, o modelo LightGBM com gabarito no formato novo (D54) | depois de P55 | Aberto |
| P47 | **A importaÃ§Ã£o automÃ¡tica travou a janela da Homol** (27/11, 1Âª passada: 7 conversas grandes de uma vez). Ler a origem, montar os documentos e gravar rodam no processo principal. Corrigir: trabalho pesado fora do processo da janela (como a fila de gravaÃ§Ã£o), uma conversa por vez com pausa, e sÃ³ com o app ocioso (sem agente trabalhando) | **urgente**, antes de alguÃ©m mais usar | Aberto |
| P48 | Janela de cartÃ£o do **EscritÃ³rio 3D** ainda sem o "Pode fazer" (o detalhe do Quadro jÃ¡ tem) | quando der | Aberto |
| P49 | Retrabalho visto no uso real (27/11): o agente **parou no meio** e foi preciso mandar "Continua"; uma **falha ao salvar um download** ("deu ruim pra salvar o arquivo") | prÃ³xima rodada de correÃ§Ãµes | Aberto |
| P50 | Tempo por pedido na Homol: os pedidos lentos fazem 13â€“17 "rodar script na pÃ¡gina" e 8â€“13 capturas â€” ver se o lembrete de conferir a tela pede conferÃªncia demais (liga com P30) | junto com P30 | Aberto |
| P51 | Yann instalar a Homol 0.1.195 (prompt entregue: release ou gerar da branch pÃºblica `homol-0.1.195` do original) e mandar os casos dele | quando ele puder | Aberto |
| P43 | Rodar de novo `scripts/bateria/fumaca-memorias.mjs` (o script foi corrigido sem nova rodada) | na prÃ³xima mudanÃ§a do memorista | Aberto |

## 4f. AvaliaÃ§Ã£o contra as metas (27/11, Mac) â€” chegamos ou nÃ£o?

Metas aprovadas (D41, D24): **sem IA** â‰¥ 75% e < 200 ms; **com IA de retaguarda** â‰¥ 90% com â‰¤ 15 mil tokens por
mensagem; tokens Ã© a mÃ©trica principal de custo. Melhor configuraÃ§Ã£o medida: **busca nova + IA de retaguarda + layout
novo das memÃ³rias**, nos 81 pedidos reais (Â§4e).

| Meta | Alvo | Medido | Chegou? |
|---|---|---|---|
| Tokens por mensagem (com IA) | â‰¤ 15 mil (hoje 7,7 mil no acervo real) | **3,2 mil** (âˆ’59% do Sonnet) | âœ… |
| Tempo sem IA | < 200 ms | 10â€“40 ms | âœ… |
| Tempo com IA | (sem meta; Sonnet 3,5 s) | 2,8 s (IA em 60 de 81) | â— melhor, mas ainda espera a IA |
| Estabilidade sem IA | 100% | 100% | âœ… |
| Nota com IA | â‰¥ 90% | **79%** (Sonnet hoje: 43%) | âŒ falta 11 pontos |
| Nota sem IA | â‰¥ 75% | 59% | âŒ |
| Achar quando precisava | (Sonnet 99%, mas com lixo) | 70% | âŒ ponto fraco |
| Ficar quieto quando nÃ£o precisava | (Sonnet 14%) | 87% | âœ… |

**Resposta curta:** em **custo e velocidade, sim** â€” menos da metade dos tokens, mais rÃ¡pido e muito menos memÃ³ria
inÃºtil no contexto do que o seletor de hoje. Em **qualidade, ainda nÃ£o**: a nota (79%) passou longe do Sonnet de hoje
(43%), mas nÃ£o chegou aos 90% combinados, e o ponto fraco Ã© **achar a memÃ³ria quando ela Ã© necessÃ¡ria** (70% Ã— 99%).

**Ressalvas da mediÃ§Ã£o (pesam na confianÃ§a):**
- gabarito feito pelo Opus e **ainda nÃ£o conferido pelo Erick** (`~/agent-code-ambiente-real/revisao.md`);
- 81 pedidos, **1 repetiÃ§Ã£o**, **sem o juiz** (toda memÃ³ria a mais conta como erro);
- pedidos vindos sÃ³ de 3 origens neste Mac (Gabarito/agent-code, conversas avulsas, geral); outros projetos sÃ³ tÃªm memÃ³rias;
- cada pedido Ã© avaliado com sÃ³ as 2 mensagens anteriores, nÃ£o com a conversa inteira (o tema da conversa nÃ£o se acumula).

### O que pode ser melhorado e estudado (ordem sugerida)

| # | Ideia | Por quÃª | Custo para medir |
|---|---|---|---|
| M1 | Erick confere o gabarito (`revisao.md`) | Sem isso a nota pode estar enviesada pelo Opus | 0 tokens |
| M2 | Repetir 3Ã— e ligar o juiz das extras | D2: sÃ³ vale ganho acima da variaÃ§Ã£o | ~750 mil tokens |
| M3 | Avaliar conversas inteiras (tema acumulado) em vez de pedido + 2 anteriores | No app o tema da conversa persiste (D32); hoje o teste comeÃ§a do zero | baixo (sem IA) + 1 rodada |
| M4 | Modelo de sentido mais novo (ex.: multilingual-e5 / bge-m3), medindo RAM e 1Âª carga (D44) | 5 de 37 certas nÃ£o chegam Ã s 20 candidatas; parÃ¡frase fraca | 0 tokens (sem IA) |
| M5 | Degraus de verdade: Haiku primeiro, Sonnet sÃ³ se o Haiku ficar inseguro (D36) | IA em 60 de 81: um modelo mais rÃ¡pido reduz o tempo | 1 rodada |
| M6 | Rodar a escolha em paralelo com a preparaÃ§Ã£o do envio (jÃ¡ existe para o seletor atual) | Esconde os ~2,8 s da IA atrÃ¡s do resto do envio | 0 tokens (no app) |
| M7 | Qualidade dos gatilhos: o memorista escreve com as palavras reais das conversas que geraram a memÃ³ria | Gatilhos gerados "de fora" ainda erram o jeito do Erick pedir | ~40 mil tokens |
| M8 | Ampliar o teste real: as 592 memÃ³rias e os pedidos do Windows (P29) | Mais volume e mais projetos | Windows |
| M9 | Ligar no app Homol atrÃ¡s de opÃ§Ã£o, com volta automÃ¡tica ao Sonnet (D46/F6), e medir na bateria | Prova no uso real | bateria |

## 4g. Acervo de 592 no Windows (27/11, 20 casos, 1 repetiÃ§Ã£o, juiz Sonnet, memÃ³rias SEM gatilhos)

| Seletor | Nota | Cobertura | MemÃ³rias/pedido | Tokens/mensagem |
|---|---|---|---|---|
| Sonnet hoje (D24) | 93% | 92% | 8,0 | ~60 mil |
| grafo-ia, peso, piso 0,55, relativo 0,75 | 56% | 54% | 1,8 | 3,3 mil |
| grafo sem IA, peso, piso 0,55, relativo 0,75 | 35% | 35% | 1,1 | 0 |
| grafo sem IA, peso, piso 0,45, relativo 0,75 | 55% | 53% | 2,1 | 0 |
| grafo sem IA, peso, piso 0,40, relativo 0,35 | **61%** | 59% | 6,3 | 0 |
| grafo sem IA, filtro, piso 0,40, relativo 0,35 | 47% | 44% | 5,1 | 0 |

Leitura: (1) **tema como peso confirma D47** aqui tambÃ©m (+14 pontos sobre filtro); (2) os cortes de D47 (0,55 / 0,75),
calibrados no acervo de mentira, **cortam demais** neste acervo: precisÃ£o 100%, mas cobertura baixa; (3) a IA de retaguarda
herda essa busca curta (melhor sentido abaixo de 0,40 â†’ "nada", sem perguntar) e fica em 56%. Os cortes precisam ser
calibrados por acervo, nÃ£o fixos. **MediÃ§Ãµes pausadas pelo Erick (27/11):** nÃ£o gastar tokens testando a busca atÃ© ela
estar pronta; o prÃ³ximo passo Ã© construir (P37), e sÃ³ depois medir.

## 4d. Acervo caÃ³tico â€” pior cenÃ¡rio (26/11 noite, Mac, sem juiz)

Gerador: `scripts/medicoes/ambiente-memorias/gerar-acervo-caotico.mjs` (600 memÃ³rias de mentira, 20 temas, alguns
parecidos; soltas na raiz, pasta genÃ©rica ou errada, sem cabeÃ§alho/data, erros de digitaÃ§Ã£o, repetidas, contradiÃ§Ãµes,
memÃ³rias com dois assuntos, ruÃ­do dentro e fora do tema; 64 perguntas com gabarito e etiquetas). AnÃ¡lise por cenÃ¡rio:
`analisar-caotico.mjs`. Calibrado na semente 7 e **conferido na semente 11** (acervo que a busca nÃ£o viu).

| Seletor (sem IA) | Nota s7 | Nota s11 | ObservaÃ§Ã£o |
|---|---|---|---|
| lexical | 14% | 18% | â€” |
| local-hibrido | 41% | 35% | base anterior |
| grafo, tema como **filtro** (D36), piso 0,55 | 42% | 32% | zera "dois assuntos" e "regra geral"; soltas na raiz 18% |
| **grafo, tema como peso**, piso 0,55, relativo 0,75 | **49%** | **49%** | igual nos dois acervos; "nada se aplica" 80% |

Achados: (1) sem piso de sentido, a busca sempre trazia algo ("conta" casava com "prestaÃ§Ã£o de contas") â€” corrigido;
(2) vizinhos do grafo entravam sem relaÃ§Ã£o com o pedido â€” corrigido; (3) **tema como filtro esconde** as soltas, as
regras gerais e o 2Âº assunto do pedido â€” com tema como peso a nota sobe ~+10 pontos nos dois acervos; (4) pergunta
com outras palavras continua fraca (13%): Ã© o limite do sentido local, alvo dos degraus de IA (etapa 6).
Pergunta direta: 79%; com erro de digitaÃ§Ã£o: 46%; tema parecido: 48%.

## 4e. Pedidos reais do Erick (26/11 noite, Mac)

`scripts/medicoes/ambiente-real/` monta, fora do repo, as 73 memÃ³rias reais (9 projetos) e 81 pedidos reais sorteados
das conversas gravadas (com as 2 mensagens anteriores como contexto); gabarito pelo Opus (~300 mil tokens â€” usado sem
avisar o Erick; regra nova: modelo caro sÃ³ com aviso). 44 pedidos nÃ£o precisavam de memÃ³ria, 37 precisavam.

| Seletor | Nota | NÃ£o precisava â†’ ficou quieto | Precisava â†’ achou | Custo |
|---|---|---|---|---|
| Sonnet (hoje) | 43% | 14% | 99% | US$ 2,32 / 81, 3,5 s |
| grafo sem contexto | 57% | 99% | 8% | 0 |
| grafo com contexto, piso 0,55 | 58% | 95% | 14% | 0 |
| grafo com contexto, piso 0,45 | 59% | 72% | 42% | 0 |

Leitura: pedidos reais sÃ£o curtos e dependem da conversa; o contexto ajuda, mas sozinha a busca troca "quieta"
por "achar". PrÃ³ximo passo: **IA de retaguarda** (Sonnet sÃ³ na zona de dÃºvida, com ~10 candidatas).

**IA de retaguarda medida** (`orquestracao/degraus.ts`, seletor `grafo-ia`): busca decide sozinha se o melhor sentido
â‰¥ 0,62; nada parecido (< 0,30) â†’ nenhuma; no meio, o Sonnet escolhe entre as 10 melhores candidatas.

| Seletor | Nota | Quieto quando nÃ£o precisava | Achou quando precisava | Tokens por mensagem |
|---|---|---|---|---|
| Sonnet (hoje) | 43% | 14% | 99% | 7,7 mil |
| grafo (piso 0,45) | 59% | 72% | 42% | 0 |
| **grafo + retaguarda** | **67%** | 75% | 58% | **2,9 mil** (âˆ’63%) |

A IA foi chamada em 71 de 81 (zona de dÃºvida larga demais) com ~3,3 mil tokens por chamada. PrÃ³ximos ajustes:
estreitar a zona e montar as candidatas tambÃ©m pelo tema da conversa (a certa Ã s vezes nÃ£o estÃ¡ entre as 10 por sentido).

**Ajustado (2Âª rodada):** diagnÃ³stico grÃ¡tis mostrou que semelhanÃ§a alta nÃ£o garante acerto (busca sozinha 2/8), que
abaixo de 0,40 a busca sozinha jÃ¡ acerta 16/21, que o tema da conversa erra (12/37) e que 20 candidatas trazem a certa
em 29/37 (10 â†’ 25/37). MudanÃ§as: 20 candidatas por sentido, contexto 600 caracteres, candidata em 120 caracteres,
"nada parecido" < 0,40 sem IA, atalho "confiante" sÃ³ â‰¥ 0,80.

| Seletor | Nota | Quieto quando nÃ£o precisava | Achou quando precisava | Tokens por mensagem | Chamadas Ã  IA | Tempo mÃ©dio |
|---|---|---|---|---|---|---|
| Sonnet (hoje) | 43% | 14% | 99% | 7,7 mil | 81/81 | 3,5 s |
| grafo + retaguarda (1Âª) | 67% | 75% | 58% | 2,9 mil | 71/81 | 3,4 s |
| **grafo + retaguarda (2Âª)** | **75%** | **86%** | 62% | **3,2 mil** (âˆ’59%) | 60/81 | 3,0 s |

Ponto fraco: achar quando precisava (62% Ã— 99% do Sonnet). PrÃ³xima alavanca: layout das memÃ³rias (gatilhos com as
palavras do usuÃ¡rio, gravados pelo memorista).

**Layout novo das memÃ³rias (ideia do Erick, 27/11):** no cabeÃ§alho de cada memÃ³ria, `tema`, `gatilhos` (3â€“6 jeitos de o
usuÃ¡rio pedir aquilo, com as palavras dele) e `termos` (nomes prÃ³prios, nÃºmeros, sinÃ´nimos). Gerados para as 73 memÃ³rias
reais por `scripts/medicoes/ambiente-real/gerar-gatilhos.ts` (Sonnet vendo sÃ³ a memÃ³ria, nunca as perguntas do teste;
~75 mil tokens, uma vez sÃ³). A busca compara o pedido com o texto e com cada gatilho; a decisÃ£o de chamar a IA usa sÃ³ o
texto (gatilhos borram "nada parecido"). Com o layout novo, a certa chega Ã s 20 candidatas em 32/37 (antes 29/37).

| Seletor | Nota | Quieto quando nÃ£o precisava | Achou quando precisava | Tokens por mensagem | Tempo mÃ©dio |
|---|---|---|---|---|---|
| Sonnet (hoje) | 43% | 14% | 99% | 7,7 mil | 3,5 s |
| retaguarda, layout atual | 75% | 86% | 62% | 3,2 mil | 3,0 s |
| **retaguarda, layout novo** | **79%** | **87%** | **70%** | **3,2 mil** (âˆ’59%) | **2,8 s** |

Busca sozinha com o layout novo empata (59%): o ganho aparece com a retaguarda. DecisÃ£o proposta D48.

## 4c. Ambiente controlado â€” resultados (26/11, Windows, 20 casos Ã— 3 repetiÃ§Ãµes, juiz Sonnet)

Acervo de teste: 592 memÃ³rias de outro usuÃ¡rio (`%USERPROFILE%\agent-code-ambiente`, fora do repo).
Seletor = o cÃ³digo do app de hoje (`selectMemoriesWithHaiku`, modelo Sonnet 5.5), chamado por script.
Nota = F1 por pedido (extras julgadas pelo Sonnet: Ãºtil conta a favor, neutra fora, atrapalha contra).

| CenÃ¡rio | Nota | Cobertura | MemÃ³rias/pedido | Extras que atrapalham | **Tokens de entrada/mensagem** | Tempo | Mesma escolha nas 3 rep. |
|---|---|---|---|---|---|---|---|
| Sonnet, acervo original | 93% | 92% | 8,0 | 0,0 | **~59.900** | 4,9 s | 30% |
| Sonnet, acervo consolidado (548) | 92% | 93% | 7,6 | 0,2 | **~57.100** | 4,9 s | 30% |
| Busca por palavras (sem IA) | 48â€“50% | 45â€“48% | 9,9 | ~0,1 | 0 | ~0 s | 100% |
| **Algoritmo sem IA (palavras + sentido local + recÃªncia), corte 0,35** | 53% | 50% | 5,0 | 0,0 | **0** | ~60 ms | 100% |
| Algoritmo sem IA, corte 0,35, atÃ© 8 | 60% | 57% | 6,3 | 0,0 | **0** | ~46 ms | 100% |
| **Algoritmo sem IA, sem corte, atÃ© 8 (melhor atÃ© agora)** | **63%** | **60%** | 8,0 | 0,05 | **0** | ~46 ms | 100% |
| Algoritmo sem IA, atÃ© 3 / atÃ© 5 (sem corte) | 48% / 53% | 46% / 50% | 3,0 / 5,0 | 0,05 | 0 | ~50 ms | 100% |
| Com diversidade MMR (Î» 0,7), qualquer quantidade | 39% | 37% | 3â€“8 | 0 | 0 | ~45 ms | 100% |

ConclusÃµes:
- **3/5/8 por mensagem (D27, 26/11):** mais memÃ³rias = mais cobertura (3â†’46%, 5â†’50%, 8â†’60%), quase nada atrapalha. O teto hoje Ã© a **cobertura**, nÃ£o a quantidade. **MMR piorou** (37%): as memÃ³rias certas de um mesmo pedido sÃ£o parecidas entre si e se excluem; e o MMR usa sÃ³ o sentido, perdendo as palavras. NÃ£o entra assim.
- O seletor de hoje **acerta bem** (93%) e quase nada do que traz a mais atrapalha. A "precisÃ£o 36%" da prova era gabarito rÃ­gido demais.
- O problema Ã© **tokens e estabilidade**: ~60 mil tokens de entrada por mensagem sÃ³ para escolher (ele lÃª os cabeÃ§alhos de todas as memÃ³rias) e sÃ³ 30% dos pedidos repetem a mesma escolha.
- **ConsolidaÃ§Ã£o (D23) feita assim nÃ£o mexe no ponteiro:** 592 â†’ 548 (36 fusÃµes, 7,4%), âˆ’5% de tokens, nota igual. O consolidador nÃ£o marcou **nenhuma contradiÃ§Ã£o** (juntou duas regras de branch de um projeto como "complementares"; a dupla do commit nem caiu no mesmo grupo) â€” limitaÃ§Ã£o a corrigir antes de usar como memorista.
- **Alvo dos algoritmos (prÃ³xima fase):** manter a nota perto de 93% cortando os ~60 mil tokens/mensagem â€” ex.: prÃ©-filtro rÃ¡pido (palavras + semelhanÃ§a local) que manda ao Sonnet sÃ³ ~30â€“50 candidatas em vez de 592 cabeÃ§alhos â€” e aumentar a estabilidade.

Ferramentas (no repo, sem dado real): `scripts/medicoes/avaliar-escolha-memorias.ts` (+ mÃ©tricas, juiz `juiz-memorias.ts`), `consolidar-memorias.ts`, `traduzir-casos.ts`, `censo-memorias.mjs`. Formato dos casos: `scripts/medicoes/ambiente-memorias/LEIAME.md`.

## 4b. Primeira mediÃ§Ã£o real (Mac, 25/11, **1 mensagem sÃ³ â€” indÃ­cio, nÃ£o conclusÃ£o**)

`turn-timing` de uma mensagem no app de teste: 16,6 s no total, dos quais **7,2 s antes de enviar ao modelo**:
catÃ¡logo de skills **4,0 s**, escolha de memÃ³rias (Sonnet) **~3,2 s** depois dos catÃ¡logos (nÃ£o ficou em paralelo),
inÃ­cio do CLI 0,3 s; primeira resposta do modelo em 9,8 s. Confirmar com mais mensagens (P18).

## 5. O que jÃ¡ existe e nÃ£o pode quebrar

- `memory_propose` Ã© o Ãºnico caminho de gravar memÃ³ria (arquivo + Ã­ndice + tabela). BibliotecÃ¡rio usa o mesmo.
- Cofre: segredos viram `{{secret:nome}}`; nada da orquestraÃ§Ã£o pode copiar valores do cofre para grafo, Ã­ndice ou logs.
- `context_turn.memories_json` guarda quais memÃ³rias entraram em cada turno: Ã© a fonte do backfill.
- Curador diÃ¡rio (`memoryCurator.ts`), escolha de memÃ³rias por mensagem (`memorySelectionHaiku.ts`, hoje com Sonnet 5.5) e gate do TypeSafe (`typesafe/memoryGate.ts`).
- O orÃ§amento do `resources/agent.md` estÃ¡ no limite (sobram ~70 bytes): regra nova exige enxugar outra.

## 6. Pesquisas a ler (D22) â€” lista inicial, de memÃ³ria, a confirmar com links na pesquisa

| Trabalho | O que faz | LigaÃ§Ã£o com o nosso desenho |
|---|---|---|
| Generative Agents (Park et al., Stanford, 2023) | Nota de cada memÃ³ria = recÃªncia (decaimento exponencial) + importÃ¢ncia + relevÃ¢ncia | Exatamente a "pontuaÃ§Ã£o = semelhanÃ§a Ã— recÃªncia" (D6, D8) |
| MemGPT / Letta (2023) | MemÃ³ria em camadas: nÃºcleo sempre no contexto, memÃ³ria de recordaÃ§Ã£o e arquivo; o prÃ³prio agente busca nas camadas por ferramenta | NÃ­veis fast/curto/mÃ©dio/longo (D9) e a ferramenta "buscar memÃ³ria" (D10) |
| HippoRAG (2024) | Grafo de conhecimento + PageRank personalizado a partir dos termos da pergunta | Grafo e vizinhos provÃ¡veis (D13) |
| GraphRAG (Microsoft, 2024) | Agrupa o grafo em comunidades (Leiden) em vÃ¡rios nÃ­veis, com resumo de cada uma | Hierarquia tema â†’ subtema â†’ memÃ³ria; leidenalg (D14) |
| RAPTOR (2024) | Ãrvore de resumos recursivos: folhas sÃ£o textos, nÃ³s de cima sÃ£o resumos | Longo prazo consolidado em resumos (D12) |
| Zep / Graphiti (2025) | Grafo de conhecimento com tempo: quando o fato valeu e quando foi registrado | Datas de criaÃ§Ã£o/modificaÃ§Ã£o nas ligaÃ§Ãµes (D8) |
| A-MEM (2025) | MemÃ³ria agÃªntica no estilo Zettelkasten: cada nota nova cria ligaÃ§Ãµes e atualiza as antigas | BibliotecÃ¡rio reorganizando e ligando memÃ³rias (D11) |
| Mem0 (2025) | Camada de memÃ³ria com extraÃ§Ã£o, atualizaÃ§Ã£o e grafo opcional | ReferÃªncia de produto pronto, para comparar |
