# Checklist da seleção de memórias

Atualizado em 30/11/2026. Este documento explica, para quem não acompanhou as conversas, **o que já
está pronto na seleção de memórias do Agent Code e tudo o que falta**, item por item. Para cada item
pendente há cinco partes: **o que é**, **por que importa**, **como fazer**, **como saber que
terminou** e **custo** (tempo, tokens ou risco). As decisões citadas (D60, D77…) estão explicadas
com os números em [`REGISTRO.md`](REGISTRO.md).

## Pendências em ordem de prioridade (30/11)

Avaliação feita em 30/11 comparando o desenho (D30–D38, D70, `ARQUITETURA-BUSCA.md`) com o que está no
app. Cada item tem o detalhe na seção indicada ou no `REGISTRO.md`.

1. **Conferir no uso real que a resposta começa mais cedo** (D81, feito em 30/11). O que é: o envio deixou
   de esperar a escolha de memórias quando a IA está decidindo. Como saber que deu certo: no painel da aba
   Memórias, "Começar a responder" cai em relação aos 14,1 seg de média dos 7 dias anteriores; no
   `sessions.log`, turnos com `memoryDeferred` têm `enqueued` perto de `otherConversations`. Risco: pergunta
   respondida sem ferramenta, com a escolha indo para a IA, sai sem a memória (limite anotado na D81).
2. ~~**Catálogo de skills lento antes de cada envio** (P64)~~ — ✅ 30/11 (D82, D83): preparo em paralelo e o envio
   não espera mais a sincronização do kit quando nada mudou. Conferir no `sessions.log` que `skillCatalog`
   fica perto de 0 nas mensagens seguintes de uma conversa.
3. ~~**Subagentes ainda no seletor antigo**~~ — ✅ 30/11 (D82): subagentes pela busca nova.
4. **Agente com ações demais por pedido** (P30, P49, P50): 60–70 ações em alguns pedidos e paradas no meio.
   Não é da busca, mas é o maior problema de velocidade anotado.
5. ~~**Temas ligados sem efeito** (P65)~~ — ✅ 30/11 (D84): força recalculada (perfis centrados). Medição achou
   e corrigiu uma perda da D78: a IA vendo só o tema perdia a memória certa em 4 de 8 casos difíceis; agora vê
   o tema + as 2 melhores de outros assuntos (7 de 8). Conferir no Monitor as marcadas "outro tema".
6. **Grafo de memórias pelo uso** (P42, seções 3.2 e 3.3): `usadas_juntas` e PageRank a partir do
   registro de uso, que já tem os dados.
7. **Nível pelo uso** (P66) — ◐ 30/11 (D85): memória usada hoje vira fast e é olhada primeiro. Falta a
   **importância pelo uso** (espera o retreino do modelo, seção 2) e o **resumo do longo prazo** (P67).
8. **Decisão do Erick sobre os exemplos do modelo destilado** (seção 2.1): uso diário (grátis, semanas)
   ou rodar a IA nos 418 pedidos antigos (~1,5 milhão de tokens).
9. **Remarcar as memórias atuais como observação** (seção 3.1): só as novas são marcadas; o bibliotecário
   faria as atuais (custa tokens).
10. ~~**Conferir "Abrir no navegador"**~~ — ✅ 30/11 (D85), conferido no app instalado. Falta conferir a
    **busca resumida na conversa** com mensagens reais.
11. **Memórias novas do Claude Code não sobem sozinhas** (D86). Memória criada nas conversas do Claude
    Code (fora do Agent Code) só entra no servidor quando é copiada para a pasta de memórias do Agent
    Code. Em 30/11 foram copiadas as 4 que faltavam. **Como fazer:** repetir a comparação de vez em
    quando ou automatizar (o curador do app já lê as conversas do Claude Code — ver P44). **Custo:**
    nenhum token para copiar; o memorista/bibliotecário passa as novas para o layout novo.
12. **Operação:** versão do Windows (seção 5.1: a publicada no GitHub é a 0.1.197; o Mac já está na 0.1.201), trocar a senha do Neon (5.4, P54),
    régua única de medição e bateria completa com a árvore ligada (seção 7).

## Como a seleção de memórias funciona hoje (resumo do caminho)

A cada mensagem do usuário, o app decide se alguma memória salva deve ir junto no prompt, e qual. O
caminho completo, com o porquê de cada parte, está em [`ARQUITETURA-BUSCA.md`](ARQUITETURA-BUSCA.md);
resumo (estado de 30/11, 0.1.201):

1. **Palavras-chave** da mensagem que existem nas memórias e são raras no acervo; sem nenhuma, as da
   conversa recente.
2. **Tema**, pela votação das 5 memórias que a busca acha primeiro (mensagem + conversa). Uma entidade
   da mensagem que aponte um tema com folga manda; no início da conversa, uma palavra que só existe num
   tema também (D74). Votação apertada: o 2º tema também entra no que a IA vê.
3. **Descida em degraus dentro do tema**: observações e fast → curto → médio → longo → regras gerais. O
   nível de cada memória sai da data mais recente entre criação, modificação e **último uso** (D85).
   Para cada candidata, o modelo de decisão dá a chance de 0 a 1. **Chance ≥ 0,8: para ali e decide
   sozinho**, sem IA (D77).
4. **IA só na dúvida**: o Sonnet vê 8 candidatas — as do tema (e do 2º, se apertado), as regras gerais
   e **as 2 melhores de outros assuntos** como rede de segurança (D84) — e escolhe quais mandar, ou
   nenhuma.
5. **Regras do grafo** (substituída nunca vai; contraditórias não vão juntas) e **controle de "já
   enviada"**.
6. **O envio não espera**: se a IA ainda está decidindo depois de 0,3 s, a mensagem sai e as memórias
   entram pelo gancho quando chegam (D81). O preparo do envio roda em paralelo (D82) e o catálogo de
   skills não espera quando nada mudou (D83).
7. **Subagentes** passam pela mesma busca (D82).

Tudo aparece na aba **Memórias** (árvore completa, grafo, painel de tempos, abrir no navegador do PC)
e numa linha embaixo de cada mensagem da conversa.

## O que já está pronto

| Peça | O que faz | Decisão |
|---|---|---|
| Busca local | Palavras (MiniSearch) + sentido (e5 no computador) + assunto da conversa, sem IA | D60, D61 |
| Árvore em degraus | O caminho acima; decide sozinha com chance ≥ 0,8. Nos 81 pedidos: IA de 81 para 26 chamadas, omissões 4 de 45 (antes 5) | D72, D77 |
| IA na dúvida com rede de segurança | Tema + 2 melhores de fora: memória certa entre as 8 em 7 de 8 casos difíceis (só tema: 3 de 8) | D84 |
| Velocidade do envio | Não espera a IA das memórias, preparo em paralelo, skills sem espera (previsões; conferir no uso) | D81–D83 |
| Índice | Troca atômica; vetores das memórias e dos gatilhos em disco (preparo 38,7 s → 59 ms); nível pelo uso | D79, D85 |
| Monitor | Árvore completa (tipo por cor, nível por símbolo), grafo, painel de tempos médios, navegador do PC, busca resumida na conversa | D73–D75, D79, D80, D85 |
| Registro de uso | Uma linha por escolha, sem texto da mensagem; tokens reais; sinais para o modelo destilado | P42, D79 |
| Memorista | Marca observações (`nivel: observacao`) | D79 |
| Bibliotecário | Tema com certeza + catálogo, repetidas pelo sentido, árvore por nível, força entre temas centrada | D63–D67, P55, P56, D84 |
| Subagentes na busca nova | Antes: Sonnet lendo todas as memórias | D82 |
| Retomada em conta extra | Conversa de conta Claude extra no Mac retoma sem "Not logged in" | D76 |
| Memórias do Claude Code no servidor | As 4 que faltavam subiram em 30/11 (adotadas no banco na nuvem ao abrir o app) | D86 |

## 1. Acompanhar a árvore no uso real

### 1.1 Usar o app e observar o Monitor por cerca de uma semana

- **O que é:** usar o Agent Code normalmente e, de vez em quando, abrir a aba Memórias para ver as
  últimas mensagens: quais a árvore decidiu sozinha ("decidiu sozinha") e quais passou para a IA
  ("passou para a IA").
- **Por que importa:** os números de hoje vêm de 81 pedidos antigos, conferidos à mão. O uso real
  tem pedidos diferentes (novos projetos, conversas longas). Só no uso dá para ver se a árvore
  continua acertando e quanto ela realmente economiza.
- **Como fazer:** nada a instalar. Ao notar uma escolha estranha (memória que não tinha a ver, ou
  falta de uma que devia ir), anotar o texto da mensagem e a hora — o Monitor guarda o caminho.
- **Como saber que terminou:** uma semana de uso, ou umas 100 mensagens registradas.
- **Custo:** nenhum token a mais; atenção do usuário.

### 1.2 Lista dos erros da árvore

- **O que é:** juntar os casos em que a árvore decidiu sozinha e errou.
- **Por que importa:** cada erro mostra o que o modelo de decisão ainda não sabe; vira exemplo de
  treino para o modelo destilado (item 2) e pode revelar uma regra simples que falta.
- **Como fazer:** a partir das anotações do 1.1 e do histórico do Monitor
  (`agent-code-local/monitor-memorias.jsonl`).
- **Como saber que terminou:** lista revisada pelo usuário, com o que deveria ter ido em cada caso.
- **Custo:** nenhum token.

### 1.3 Tabela antes/durante/depois com números reais

- **O que é:** refazer a comparação das quatro fases (Haiku, Sonnet lendo tudo, busca + Sonnet,
  árvore) usando o registro do uso real.
- **Por que importa:** a tabela de hoje mistura medições de testes diferentes; com o uso real, a
  "fase árvore" passa a ter números próprios (tempo médio, % decidido sem IA, tokens).
- **Como fazer:** ler `agent-code-local/memoria-uso.jsonl` (cada linha tem `decidiu: 'arvore' | 'ia'`
  e o tempo) e o histórico do Monitor; escrever o resultado no REGISTRO.
- **Como saber que terminou:** tabela no REGISTRO com pelo menos uma semana de uso.
- **Custo:** nenhum token.

## 2. Modelo destilado (aprender com a IA)

O modelo de decisão atual foi treinado com só 81 pedidos, quase todos com conversa antes. O "modelo
destilado" é o mesmo tipo de modelo pequeno (roda no computador, sem tokens), treinado com **muitas
decisões da IA**: ele aprende a decidir como a IA decidiria, e vai assumindo os casos em que concorda
com ela.

### 2.1 Decidir como juntar os exemplos

- **O que é:** escolher de onde vêm as decisões da IA para o treino.
- **Opções:**
  - **Só o uso do dia a dia:** cada mensagem em que a IA decide já fica gravada no registro de uso.
    Grátis, mas leva semanas para juntar algumas centenas.
  - **Rodar a IA nos 418 pedidos reais** das conversas antigas (os mesmos de onde saíram os 81):
    pronto em uma ou duas horas, **~1,5 milhão de tokens**.
- **Por que importa:** com 81 exemplos o modelo erra muito em casos novos (foi o que a validação
  cruzada mostrou na D69).
- **Como saber que terminou:** decisão tomada pelo usuário e registrada no REGISTRO.
- **Custo:** zero ou ~1,5 milhão de tokens, conforme a opção.
- **Estado (30/11): a coleta do uso diário já funciona; falta decidir se roda a IA nos 418 pedidos.**
  Cada mensagem em que a IA decide grava no registro de uso (`memoria-uso.jsonl`) os 19 sinais de cada
  candidata (só números) e o que a IA escolheu. `node scripts/arvore/registro-para-treino.mjs --saida <extra.csv>`
  transforma isso em exemplos, e `cascata.py --extra <extra.csv>` treina com eles **sem nunca medir neles**:
  a nota continua sendo nos 81 pedidos conferidos (portão — o modelo novo só vai ao app se ganhar).
  Testado de ponta a ponta com um registro de exemplo (20 decisões → 160 exemplos). As linhas antigas do
  registro não têm os sinais; os exemplos começam a contar a partir da versão com esta mudança.

### 2.2 Treinar os casos difíceis de hoje

- **O que é:** treinar o modelo com os dois casos em que a árvore hoje sempre passa para a IA:
  **mensagens sem conversa antes** (o começo de uma conversa) e **perguntas amplas**
  ("quais as novidades do Gabarito?").
- **Por que importa:** nos testes com os gatilhos das memórias (403 perguntas curtas, sem conversa),
  **100%** foram para a IA, porque o modelo nunca chega a 0,8 sem conversa. É onde está a maior parte
  das chamadas à IA que sobraram.
- **Como fazer:** incluir nos exemplos a característica "tem conversa antes" variando, e treinar com
  validação cruzada (nunca medir nos mesmos pedidos do treino). Script: `scripts/arvore/cascata.py`.
- **Como saber que terminou:** nos gatilhos, a árvore passa a decidir sozinha parte dos casos sem
  perder acerto, medido com `scripts/arvore/medir-descida.ts`.
- **Custo:** nenhum token para treinar (depende dos exemplos do 2.1).

### 2.3 Reduzir as memórias a mais

- **O que é:** quando decide sozinha, a árvore às vezes manda uma memória que não precisava
  (3 casos nos 81 pedidos).
- **Por que importa:** memória a mais gasta contexto e pode puxar a resposta para o assunto errado.
- **Como fazer:** olhar os 3 casos no registro de teste (Monitor → "Abrir registro de teste" →
  `registro-81.json`) e ver o padrão; em geral é memória de visão geral do projeto. Ajustar no treino
  ou numa regra.
- **Como saber que terminou:** medição nos 81 pedidos com menos injeções indevidas e sem omissão a
  mais.
- **Custo:** nenhum token.

## 3. Melhorias da árvore

### 3.1 O memorista marcar observações

- **O que é:** o primeiro degrau da árvore são as **observações** (particularidades de um tema que
  não envelhecem) e as memórias **fast** (menos de 1 dia). Nas memórias reais **não existe nenhuma
  observação**, então esse degrau está sempre vazio.
- **Por que importa:** o desenho prevê que o mais importante e o mais recente sejam olhados primeiro.
- **Como fazer:** ajustar a instrução do memorista para marcar `observacao` quando o fato é uma
  particularidade duradoura do tema; o bibliotecário pode sugerir para as antigas.
- **Como saber que terminou:** o Monitor mostra o degrau "Observações e fast" com memórias.
- **Custo:** poucas chamadas do memorista (já acontecem a cada conversa).
- **Estado (30/11): feito para memórias novas.** O memorista responde `"observacao": true` quando o
  fato é particularidade permanente do tema (regra, convenção, preferência ou correção que vale sempre);
  vira `nivel: observacao` no cabeçalho e a memória fica no 1º degrau para sempre (não envelhece). Na
  dúvida ele responde false. **As memórias que já existem não foram remarcadas** — dá para o bibliotecário
  fazer isso numa passada (custa tokens: uma chamada por lote de 10).

### 3.2 Ligações do grafo pelo uso real

- **O que é:** hoje as ligações entre memórias são "parecidas" (pelo sentido do texto). Com o modelo
  e5, quase tudo parece ligado (~0,95), então o grafo de temas e o PageRank não ajudam.
- **Por que importa:** ligações por uso ("estas duas costumam ir juntas") dizem muito mais do que
  semelhança de texto.
- **Como fazer:** a partir do registro de uso, criar a ligação "usadas juntas" com peso pela
  frequência; o bibliotecário atualiza a cada passada.
- **Como saber que terminou:** grafo com ligações de uso visível no Monitor e medição mostrando ganho.
- **Custo:** nenhum token.

### 3.3 Religar o PageRank e as relacionadas

- **O que é:** o PageRank espalha a relevância de uma memória para as vizinhas. Está desligado porque
  não ajudava com as ligações por semelhança.
- **Por que importa:** com ligações de uso (3.2), deve passar a trazer memórias complementares.
- **Como fazer:** depois do 3.2, ligar e medir nos 81 pedidos.
- **Como saber que terminou:** medição com ganho; se não houver, fica desligado e anotado.
- **Custo:** nenhum token.

### 3.4 Índice de entidades mais rico

- **O que é:** o índice liga nomes próprios, códigos e números à memória que os contém. Hoje cobre só
  9 dos 81 pedidos.
- **Por que importa:** entidade é o sinal mais seguro de "qual memória"; quanto mais cobrir, mais a
  árvore decide sozinha.
- **Como fazer:** incluir os **termos** e **gatilhos** que o memorista grava em cada memória (hoje o
  índice só olha o texto) e as palavras do catálogo de temas.
- **Como saber que terminou:** mais pedidos com entidade, medido sem perder acerto.
- **Custo:** nenhum token.

### 3.5 Subagentes no seletor antigo

- **Estado (30/11): feito (D82).** A tarefa de cada subagente passa pela árvore em degraus; IA só na
  dúvida; falha volta ao Sonnet de sempre. Aparece no Monitor como "subagente".

- **O que é:** quando o agente principal chama um subagente, as memórias do subagente ainda são
  escolhidas pelo seletor antigo (Sonnet lendo o cabeçalho de todas, ~7,7 mil tokens).
- **Por que importa:** gasto e tempo a mais em toda tarefa com subagente.
- **Como fazer:** usar a mesma escolha nova (busca + árvore + IA na dúvida) em
  `subagentMemoryInput` (`src/main/memory/memorySelector.ts`).
- **Como saber que terminou:** Monitor mostrando as seleções de subagente ("tarefa de subagente").
- **Custo:** nenhum a mais; economiza tokens.

## 4. Monitor e Escritório

### 4.1 Botão "Abrir no navegador" para o Monitor

- **O que é:** um botão que abre o Monitor numa aba do navegador, em vez de só dentro do app.
- **Por que importa:** acompanhar em outra tela sem trocar de aba no app.
- **Como fazer:** o app sobe uma página local só nesta máquina (`127.0.0.1`), protegida por uma chave
  no link, e manda os passos ao vivo para ela (mesma ideia do servidor que já atende o celular,
  `src/main/remote/remoteServer.ts`). O mesmo componente React do Monitor é usado nos dois lugares.
- **Como saber que terminou:** clicar no botão, abrir no navegador e ver uma mensagem nova aparecer ao
  vivo.
- **Custo:** nenhum token; cuidado de segurança (só `127.0.0.1`, chave obrigatória).
- **Estado (29/11): possível, não feito.** Conferido: a página web do celular (`src/phone`, servida
  pelo `remoteServer.ts` com pareamento por chave) já reaproveita telas do app (o monitor do
  Escritório) e já tem a ponte segura que chama o app (`appIpcBridge.ts`, só os canais da lista
  `REMOTE_IPC_INVOKE`). Caminho mais curto: pôr os canais do Monitor (lista, histórico e o evento ao
  vivo) nessa lista e abrir uma aba "Memórias" na página web usando o mesmo `MonitorMemorias`. Assim
  abre em qualquer navegador desta máquina ou da rede, com a mesma chave de pareamento do celular.
  Atenção: o Monitor mostra o texto das mensagens (com segredos tapados); expor na rede local segue a
  mesma regra das conversas que o celular já vê.
- **Estado (30/11): feito, falta o Erick clicar e confirmar.** Não usa a página do celular (o Erick quer o
  navegador do PC): o app sobe um servidor só em `127.0.0.1` (porta sorteada), com chave aleatória de 32
  bytes no link (depois num cookie HttpOnly), checa o cabeçalho Host (contra DNS rebinding) e só lê. A
  página é a mesma tela do Monitor (entrada `monitor.html` do build) e recebe as escolhas ao vivo por SSE.
  Testado: chave obrigatória, cookie, Host de fora recusado, `../` recusado. Não testado: abrir pelo botão
  no app instalado (abre o navegador do usuário).

### 4.2 O mesmo botão para o Escritório 3D

- **O que é:** abrir o Escritório (WebGL) no navegador.
- **Por que importa:** pedido do usuário; mesma razão do 4.1.
- **Como fazer:** reaproveitar o servidor do 4.1 e mandar os eventos do escritório (agentes
  trabalhando, chamados, energia).
- **Como saber que terminou:** o escritório anima no navegador igual ao app.
- **Custo:** nenhum token.

### 4.3 Nomes sobrepostos no grafo

- **O que é:** quando o tema tem muitas memórias juntas, os nomes se encavalam.
- **Como fazer:** mostrar nome só das candidatas e da escolhida; os outros só ao passar o mouse.
- **Como saber que terminou:** tema grande (Medstone, agent-code) legível no Monitor.
- **Custo:** nenhum.
- **Estado (29/11, 0.1.200): feito, falta conferir no uso.** Memória só mostra o nome quando é
  candidata forte, de dúvida, vista pela IA ou escolhida; as outras mostram ao passar o mouse (que
  também acende as ligações dela). Junto veio a mudança maior do grafo: ao entrar num tema, as
  memórias dele se arrumam em **anéis, um por degrau da descida** (observações e fast no centro, depois
  curto, médio, longo; `monitorMemorias/aneis.ts`), o anel do degrau atual acende e anel vazio aparece
  tracejado — dá para ver a árvore em degraus acontecendo. Conferir com uma mensagem em tema grande
  (Medstone tem 27 memórias) se os anéis cabem na tela e os nomes não se encavalam.
- **Estado (30/11): substituído.** O Erick achou o grafo com anéis ilegível e escolheu a **árvore em
  degraus**: de cima para baixo, uma linha por passo (mensagem, palavras-chave, tema, cada degrau com as
  memórias como etiquetas coloridas pela chance, decisão, IA, prompt), sem física e sem linhas cruzando.
  Degrau que não precisou ser olhado aparece apagado. O grafo (Sigma) saiu do Monitor.

### 4.4 Painel de desempenho no Monitor

- **O que é:** um resumo no topo do Monitor: tempo médio da escolha, % decidido pela árvore, chamadas
  à IA e tokens no dia.
- **Por que importa:** ver a economia sem precisar pedir medição.
- **Como fazer:** calcular a partir do histórico em disco e do registro de uso.
- **Custo:** nenhum.
- **Estado (30/11): feito, só com tempos médios** (pedido do Erick, D80): achar memória relevante, escolha
  das memórias, começar a responder e resposta completa, hoje e nos últimos 7 dias. Os tokens reais da IA
  continuam gravados no registro de uso (`tokensIA`), mas não aparecem no painel.

## 5. Contas, versões e segurança

### 5.1 Versão nova para o Windows (Homol)

- **O que é:** o Windows ainda roda a versão anterior, sem a árvore, sem o Monitor e sem as correções
  de hoje.
- **Como fazer:** no Windows, `git pull` e `npm run package:homol` (ver `docs/HOMOL.md`). A correção
  da retomada (D76) é só do macOS; no Windows conferir que a retomada continua normal.
- **Como saber que terminou:** Homol instalado com a aba Memórias.
- **Custo:** tempo de build; nenhum token.

### 5.2 Instalador do Mac

- **O que é:** no Mac a árvore só roda pelo `npm run dev`; o Agent Code instalado (0.1.199) não tem
  nada de hoje.
- **Como fazer:** `npm run package:mac`. Atenção: o `.dmg` leva as skills pessoais; não compartilhar.
- **Como saber que terminou:** app instalado com a aba Memórias.
- **Custo:** tempo de build.

### 5.3 Conferir a conta padrão do app

- **O que é:** a lista de contas do app mostra a conta padrão como **erickcardoso@**, mas o login da
  máquina (o que o Claude usa sem pasta própria) é **dev.itp@**.
- **Por que importa:** a troca automática decide pela conta que o app acha que está em uso; se o nome
  estiver errado, ele pode trocar para a conta errada ou mostrar o consumo errado.
- **Como fazer:** em Configurações → Contas Claude, conferir; se preciso, refazer o login da conta
  padrão e deixar o app atualizar.
- **Custo:** nenhum.

### 5.4 Trocar a senha do banco Neon

- **O que é:** a senha do usuário `agent-code_owner` do banco na nuvem apareceu numa conversa antes
  (P54).
- **Por que importa:** qualquer pessoa com esse texto acessa o banco com todas as conversas e
  memórias.
- **Como fazer:** no painel do Neon, gerar senha nova; atualizar a conexão em Configurações → Dados →
  PostgreSQL na nuvem (botão Salvar) no Mac e no Windows.
- **Como saber que terminou:** senha antiga não conecta; o app conecta com a nova nas duas máquinas.
- **Custo:** poucos minutos. **Prioridade alta.**

### 5.5 Teste de ponta a ponta da retomada

- **O que é:** a correção da retomada em conta extra (D76) tem teste de unidade e foi conferida à mão.
  Falta um teste que suba o app, retome uma conversa de conta extra e confira que respondeu e que foi
  para o banco.
- **Custo:** nenhum token se usar uma resposta falsa do modelo.

## 6. Bibliotecário e memorista

### 6.1 Conferir a conversão das 52 memórias que subiram do Claude

- **O que é:** em 28/11 subiram para o banco 51 memórias que estavam só no Claude Code, mais o
  catálogo. O memorista as passou para o layout novo e o bibliotecário cuidou dos temas.
- **Como fazer:** ler o relatório do bibliotecário (`agent-code-desktop/bibliotecario/ultima-passada.md`
  e o histórico) e conferir uma amostra de temas.
- **Custo:** nenhum token.

### 6.2 Palavras do catálogo para os outros temas

- **O que é:** o catálogo `bibliotecario/temas.md` tem as palavras do Aproxima e do ITP escritas pelo
  usuário; os temas criados pelo bibliotecário (Medstone, por exemplo) saíram só com o nome.
- **Por que importa:** palavra do catálogo decide o tema com segurança (D64).
- **Como fazer:** o usuário escreve as palavras de cada projeto, ou o bibliotecário sugere e o usuário
  aprova.
- **Custo:** nenhum.

### 6.3 Tema duvidoso e grafo das duvidosas

- **O que é:** quando o memorista não tem certeza do tema, marca como duvidoso; o bibliotecário vigia
  e decide depois, com uma ligação memória ↔ projeto com peso (D61).
- **Custo:** nenhum token a mais.

### 6.4 Tema `design-system`

- **O que é:** regras que valem para vários projetos (ex.: "visual sempre por referência") ganham um
  tema próprio, ligado aos projetos que as usam.
- **Custo:** nenhum.

## 7. Medições pendentes

### 7.1 Régua única para as quatro fases

- **O que é:** rodar o Haiku antigo (e o Sonnet lendo tudo) nos mesmos 81 pedidos, com a mesma regra
  de acerto, para comparar as quatro fases de verdade.
- **Por que importa:** hoje cada fase foi medida de um jeito; a nota de 93% do Sonnet (com juiz que
  perdoava memórias a mais) não se compara com os 74% da busca + Sonnet (gabarito rígido).
- **Custo:** tokens (estimar antes de rodar).

### 7.2 Bateria completa com a árvore ligada

- **O que é:** rodar a bateria de tarefas (`scripts/bateria`, `--repeticoes 3`) para medir o tempo e
  os tokens da mensagem inteira, não só da escolha.
- **Custo:** tokens das tarefas.

### 7.3 Medir a árvore a cada mudança

- **O que é:** rodar `scripts/arvore/medir-descida.ts` (81 pedidos + gatilhos, sem tokens) depois de
  cada mudança na árvore ou no modelo, e anotar no REGISTRO.
- **Custo:** nenhum token; ~2 minutos.
