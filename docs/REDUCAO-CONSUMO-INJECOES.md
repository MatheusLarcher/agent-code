# Redução do consumo de tokens das injeções (Memórias e Skillado)

Aberto em 06/12/2026. Motivo: o usuário gastou ~75% da cota de 5 horas em 20 minutos e ficou 4 dias sem
conseguir usar o Agent Code. Meta pedida: **reduzir em mais de 80%** o que Memórias e Skillado injetam em
cada mensagem. Regra de trabalho: sem subagentes (memória `geral/nunca-usar-subagentes.md`).

## 1. O que é injetado em cada mensagem (observado numa conversa real, 06/12)

Tudo isso chega ao modelo além do texto digitado pelo usuário. Os tamanhos são **estimativas** (não houve
medição de tokens reais; ver seção 6 para como medir).

| Bloco | De onde vem | Quando entra | Tamanho (estimado) |
|---|---|---|---|
| Catálogo de memórias (`[AUTHORITATIVE PERSISTENT MEMORY CATALOG]`) | `renderMemoryCatalog`, `src/main/memoryIndex.ts:48` | início da conversa | o `MEMORY.md` inteiro: ~700 entradas, dezenas de milhares de tokens |
| Atualização do catálogo (`[PERSISTENT_MEMORY_UPDATE]`) | `renderMemoryCatalogUpdate`, `memoryIndex.ts:86`; chamado em `agentSession.ts` (`refreshMemoriesIfChanged`, ~2795) | **toda vez que qualquer memória muda** durante a conversa | o catálogo inteiro de novo |
| Memórias relevantes (`--- Memória relevante: … ---`) | `chooseTurnMemories` (`memorySelectionHaiku.ts`), montado em `agentSession.ts` ~2082–2215 | toda mensagem, e de novo após cada lote de ferramentas (gancho `PostToolBatch`) | até 6.000 caracteres por vez; as memórias fixas (`sempre: true`) se repetiram em todas |
| Manual de skill (`[SKILLADO: "x" carregada …]`) | `Skillado.bloco`, `skillado.ts:354`; `consumirFixadas`, `skillado.ts:182` | uma vez por conversa por skill | até 16.000 caracteres (`SKILLADO_MAX_CARREGADA`, `skillado.ts:26`) |
| Linha `[SKILLADO] Skills para este pedido: …` | `Skillado.bloco` | toda mensagem em que há indicação | pequeno |
| `PROJECT_DOCS_CONTEXT`, `OUTRAS_CONVERSAS`, `PROJECTS_ON_THIS_MACHINE`, `SKILL_CATALOG_UPDATE` | gancho e `promptEnvelope.ts` | toda mensagem | **fora do escopo deste trabalho**; ficam anotados para uma etapa futura |

Além disso, numa conversa longa, o histórico anterior é reenviado a cada passo (isso é do Claude Code, não
deste trabalho). Cada reenvio carrega também tudo que já foi injetado antes. Por isso cortar a injeção
repetida tem efeito multiplicado.

## 2. Causas encontradas

### C1. A atualização do catálogo reenvia o catálogo inteiro
`renderMemoryCatalogUpdate` manda "o snapshot completo e autoritativo" e pede ao modelo para substituir o
anterior. Qualquer mudança (inclusive uma memória nova salva pelo próprio agente, como aconteceu hoje) custa
o catálogo inteiro outra vez. O contrato está fixado nos testes (`memoryIndex.test.ts`: "a atualização
declara substituição integral do catálogo anterior").

### C2. Memórias fixas (`sempre: true`) repetidas
Em `agentSession.ts:2182`, quando a escolha chega pelo gancho (e não pela mensagem), o código chama
`this.injectedMemories.forget(chosen.relPaths)`, porque o texto do gancho "não fica no histórico". O efeito
observado: as mesmas 2 ou 3 memórias fixas apareceram em todas as mensagens e depois de cada lote de
ferramentas. O `InjectedMemoryLedger` (`memorySelectionHaiku.ts:332`) já sabe deduplicar por hash, mas o
`forget` desfaz isso justamente para as memórias que mais se repetem.

### C3. Falso positivo na regra de citação do Skillado
`citada(nome, pedido)` (`skillado.ts:97`) considera "citada" uma skill se todas as partes do nome aparecem
como palavra no pedido. Para skill de uma palavra só e substantivo comum (`relatorios`, `security`,
`brainstorming`), qualquer menção casual basta. Hoje o texto colado do usuário dizia "relatórios dos agentes"
e o Skillado carregou o manual inteiro de `relatorios` ("você citou a skill no pedido"), sem relação com o
trabalho. A decisão de citação não passa pelo modelo, então não há freio.

### C4. Teto alto do manual carregado
`SKILLADO_MAX_CARREGADA = 16_000` caracteres por skill. O agente tem a ferramenta `Skill` para ler o resto
quando precisar.

## 3. O que vai ser feito

### M1. Atualização do catálogo em formato de diferença (resolve C1)
- Guardar, por conversa, as linhas do `MEMORY.md` que já foram entregues (`memoryCatalogLines`).
- Quando o catálogo mudar, enviar só: linhas **acrescentadas ou alteradas** e linhas **removidas**.
- O texto do bloco deixa de dizer "substitua tudo" e passa a dizer "aplique estas mudanças ao catálogo que
  você já recebeu".
- Se não houver base anterior (primeira entrega, catálogo desligado e religado, compactação da conversa),
  continua mandando o catálogo inteiro, como hoje. Nunca fica sem catálogo.
- Segredos continuam passando por `redactMemorySecrets`.

### M2. Memórias fixas enviadas uma vez por conversa (resolve C2)
- Tirar as memórias fixas (`pinnedMemoryPaths`) do `forget()` do caminho do gancho: uma vez enviadas, não
  voltam, a menos que o texto mude (hash) ou a conversa seja compactada (`injectedMemories.reset()`, já existe).
- As demais memórias escolhidas continuam com o comportamento atual.
- **Risco a verificar:** se o gancho realmente não persiste no histórico, a memória fixa enviada só pelo
  gancho ficaria sem texto nas mensagens seguintes. Por isso a primeira entrega das fixas passa a ir pela
  **mensagem** (que fica no histórico) e não pelo gancho. Conferir no código de `promptEnvelope.ts` antes de
  mudar; se não for viável, a alternativa é limitar as fixas a 1.000 caracteres cada.

### M3. Citação exige marca explícita para nome de uma palavra (resolve C3)
- Skill com nome de uma só parte (sem hífen): só conta como citada se o pedido tiver `/nome`, `` `nome` ``,
  `"nome"`, ou "skill nome"/"skill `nome`". Nomes compostos (`frontend-design`) mantêm a regra atual.
- Quando não for citada, a decisão cai no fluxo normal (conta, depois modelo), que já indica a skill sem
  carregar o manual por palavra solta.

### M4. Teto do manual carregado (resolve C4)
- `SKILLADO_MAX_CARREGADA` de 16.000 para 4.000 caracteres. A marca de corte já manda ler o resto pela
  ferramenta `Skill`.

## 4. Fora do escopo (decisão do usuário: só Memórias e Skillado)
`PROJECT_DOCS_CONTEXT`, `OUTRAS_CONVERSAS`, `PROJECTS_ON_THIS_MACHINE`, `SKILL_CATALOG_UPDATE`. Ficam como
próxima etapa se a medição mostrar que ainda pesam.

## 5. Testes e arquivos tocados
- `src/main/memoryIndex.ts` + `memoryIndex.test.ts`: diff do catálogo (M1). Os testes de "substituição
  integral" passam a valer só para a primeira entrega; novos testes cobrem acréscimo, alteração, remoção,
  sem mudança, e segredos redigidos.
- `src/main/agentSession.ts`: guardar as linhas entregues (M1) e ajustar o `forget` (M2). O arquivo já tem
  mudanças não commitadas de outra frente de trabalho: as edições são pequenas e isoladas.
- `src/main/memorySelectionHaiku.ts` + teste: dedupe das fixas (M2).
- `src/main/skillado/skillado.ts` + `skillado.test.ts`: M3 e M4.
- Nada é commitado sem ordem do usuário (memória `geral/nada-no-ar-sem-ordem-explicita.md`).

## 6. Como medir (antes e depois)
Meta: >80% menos texto injetado por mensagem. Método:
1. Conversa de teste, 10 mensagens curtas, uma delas salvando uma memória no meio.
2. Somar os caracteres dos blocos da seção 1 (Memórias e Skillado) que foram injetados em cada mensagem
   (`contextSnapshot`, `src/main/contextSnapshot/capture.ts`, guarda o que foi enviado).
3. Comparar antes e depois da mudança; estimar tokens como caracteres ÷ 3,5 (português).
4. Teste automatizado: catálogo sintético de 700 entradas, mudar 1 linha, e conferir que a atualização tem
   menos de 5% do tamanho do catálogo.

## 7. Plano de volta
Cada mudança é independente e pequena: reverter um arquivo desfaz só aquela parte. Nada muda no banco, no
formato das memórias nem na pasta de memórias.

## 8. Registro de andamento
- 06/12 — Diagnóstico e este documento.
- 06/12 — **M3 e M4 feitos** (`skillado.ts`: `citada()` exige marca para nome de uma palavra; teto 16.000 → 4.000).
- 06/12 — **M1 feito** (`memoryIndex.ts`: `memoryCatalogIndexLines` e `renderMemoryCatalogUpdate(snapshot, previousLines)`;
  `agentSession.ts`: campo `memoryCatalogLines`). Sem base anterior, o catálogo inteiro continua indo. Índice sem
  mudança (só o corpo de uma memória mudou) devolve vazio. 5 testes novos em `memoryIndex.test.ts`, incluindo o de
  700 entradas (< 5%).
- 06/12 — **M2 feito, com o escopo corrigido.** Prova de que o contexto do gancho fica no histórico: o transcript da
  conversa (`projects/…/*.jsonl`) grava registros `attachment` do tipo `hook_additional_context` para
  `UserPromptSubmit` e `PostToolBatch`. Logo, o `forget()` de `agentSession.ts` (memória entregue pelo gancho
  "não fica no histórico") estava errado e fazia as mesmas memórias fixas voltarem em toda mensagem. O `forget()` foi
  removido. A trava "uma vez por turno" que tentei dentro de `buildLiveRequestContext` foi **desfeita**: já existe o
  `lastLiveContext`, que impede a repetição entre lotes de ferramentas, e a trava nova o quebrava.
- 06/12 — Testes atualizados ao novo contrato: `agentSession.test.ts` (3 testes: catálogo por diferença e P36 sem
  repetição). Suíte `src/main`: 5.827 passam, **1 falha** (`modelo de 1M compacta passando de 500k`: espera janela de
  200000 e recebe 520000). Não tem relação com memória nem Skillado (é a janela de compactação de modelo
  desconhecido); estava fora do que mudei. Não investigado.

- 06/12 (tarde) — **M5 feito: docs do projeto uma vez só.** `UserPromptSubmit` mandava `PROJECT_DOCS_CONTEXT` (até
  9 KiB) em TODA mensagem ("o contexto vai SEMPRE, mesmo igual ao anterior"), com o comentário errado de que não fica
  no histórico. Agora `buildLiveRequestContext` devolve também `docsKey` (o bloco no orçamento cheio, que não muda
  quando só o tamanho da memória muda) e `docsParaEntrega` entrega os docs só quando a chave muda; compactar zera a
  chave. O gancho devolve `{}` quando não há nada novo (docs e memória já estão na conversa). Teste novo em
  `agentSession.memoryFallback.test.ts` (uma vez, e volta quando muda).
- 06/12 (tarde) — **M6 feito: índice de memórias compacto quando é grande.** Medido no `MEMORY.md` real do usuário:
  **393 entradas, 94.529 caracteres** (≈ 27 mil tokens; a estimativa de "700 entradas" da seção 1 estava alta).
  Acima de `COMPACT_CATALOG_ABOVE = 120` entradas (`memoryIndex.ts`), o catálogo leva as entradas da raiz só com
  título e caminho e cada pasta como uma linha `## pasta — N memórias`, mais a instrução de usar `memory_list` ou
  ler o `MEMORY.md`. **Resultado medido: 94.529 → 2.653 caracteres (−97%).** A atualização por diferença (M1) passa a
  operar sobre essas linhas compactas: salvar uma memória numa pasta só troca a linha da contagem. Índice pequeno
  (≤ 120) continua inteiro, com os ganchos. Para desfazer: subir `COMPACT_CATALOG_ABOVE`.
  **Efeito a vigiar:** o modelo não vê mais título/gancho de cada memória no começo; depende do seletor (memórias
  relevantes por mensagem) e do `memory_list`. Se o memorista passar a duplicar memórias, subir o limite.

## 9. Pendente (próximas etapas)
- **Medir numa conversa real** (seção 6): o catálogo foi medido (−97%), mas o total por mensagem ainda não foi
  medido numa conversa inteira, então os ">80% no total" **não estão comprovados**.
- `PROJECTS_ON_THIS_MACHINE`, `OUTRAS_CONVERSAS` e `SKILL_CATALOG_UPDATE` seguem reenviados por mensagem (fora do
  escopo).
- Testes instáveis sob carga (passam isolados): `sessionTasks.test.ts`, `memory/memoryFileCache.test.ts`. Falha
  fixa não relacionada: `agentSession.test.ts › modelo de 1M compacta…` (520000 × 200000).
- ~~Nada foi commitado.~~ Commitado e enviado: branch `reducao-consumo-injecoes` (erickxc/agent-code), commit 73aac262.
- **07/12 — Instalador Homol (Mac) gerado e instalado** (`dist/AgentCode-Homol-mac-arm64.dmg`, 537 MB, app
  "Agent Code Homol" em /Applications). Foi construído a partir da pasta principal do Mac, então inclui também o
  trabalho não commitado do usuário (sync, redesenho da UI, toggles Skillado/Memórias). **Não foi publicado** release
  no GitHub. A verificação de atualização do Homol mostra "404 …releases.atom": esperado, o repositório
  erickxc/agent-code é privado e o app não tem credencial; não afeta o uso.
- **FEITO em 07/12 (seção 11): o PO agora é um cartão por pedido. Antes: investigar o consumo das sessões auxiliares do PO ("product owner de um quadro de
  tarefas") e do memorista.** Suspeita: são abertas uma por mensagem (7 sessões em 10 min, 23–65 KB cada) e podem
  pesar tanto quanto as injeções. Fazer só leitura de logs/config primeiro, sem mudar nada, e mostrar ao usuário
  antes de alterar. Sem subagentes (regra do usuário).
- **Para retomar no Windows:** `git fetch` + `git checkout reducao-consumo-injecoes` (conta gh `erickxc`); rodar
  `npm test -- src/main/memoryIndex.test.ts src/main/memory/memoryTools.test.ts src/main/agentSession`; conferir a
  seção 6 (medir antes/depois numa conversa real). O trabalho de sincronização de memórias entre PCs
  (`sync-memorias` T4–T6) é outro assunto e segue pendente.

## 10. Etapa 2 — devolver as redes de segurança que o índice compacto tirou (aprovada pelo usuário em 06/12)

### Por que
O índice compacto (M6) economiza 97% do catálogo, mas tirou três coisas que a lista inteira dava ao modelo:
(1) perceber uma memória que o seletor deixou passar; (2) não salvar memória duplicada; (3) responder "o que você
sabe sobre X?". Princípio desta etapa: **nada disso mexe no seletor matemático** (`memorySelectionHaiku.ts`,
`memory/memorySelector.ts`, `typesafe`, busca nova) e nada adiciona custo fixo por mensagem.

### Opções avaliadas (todas as 7)
1 compacto atual (~0,8 mil tokens); 2 arquivo de IDs (um número não diz o assunto; só encurta o caminho, ~−17%);
3 título + caminho (~12 mil); 4 mapa de assuntos (~2–3 mil); 5 recentes e importância 5 (~1,5 mil);
6 ferramenta `memory_search`; 7 guarda de duplicata no código. Estimativas, exceto o índice atual (medido).

### Escolhidas agora: 7 e 6 (custo fixo ~0)
- **M7 — guarda de duplicata ao salvar.** Hoje `memory_propose` com `op: create` não compara com nada (verificado: não
  há detecção de duplicata em `src/main/memory/`). Passa a comparar título + gancho da proposta com as memórias
  existentes usando a MESMA busca lexical que já existe (`rankMemoriesByQuery`, `memoryIndex.ts`), normalizada por
  `similaridade = pontuação ÷ (7 × nº de termos)` (7 = máximo por termo: 6 de metadado exato + 1 de corpo). Se
  houver parecida acima do limite, a criação é **recusada com a lista** (caminho, título, similaridade) e o modelo
  decide: atualizar a existente (`update`) ou repetir com `confirmar_nova: true`. Não é silenciosa nem bloqueio
  definitivo. O limite é calibrado com as memórias reais do usuário (seção 10.1).
- **M8 — ferramenta `memory_search`.** Busca por assunto nas memórias do disco com a mesma busca lexical, devolvendo
  caminho, título e gancho (como o `memory_list`, mas ranqueada por relevância, não por texto exato). Custo fixo: só
  a descrição da ferramenta. Cobre a rede de segurança (1) e a pergunta (3). O modelo é orientado, no texto do
  catálogo compacto, a usá-la antes de salvar e quando suspeitar que falta contexto.

### Fora desta etapa
4 (mapa de assuntos) e 5 (recentes/importância): decidir depois de medir o efeito de 7 e 6. Arquivo de IDs: não
resolve consciência de assunto; só entraria como referência numa ferramenta de leitura por ID.

### 10.1 Calibração do limite de duplicata
Método: para cada uma das 393 memórias reais, título + gancho dela como se fosse uma proposta nova, contra as
outras 392 (a melhor parecida). Distribuição: p50 = 0,33; p75 = 0,42; p90 = 0,50; p95 = 0,56; p99 = 0,79.
Topo: 0,94 e 0,89 (agent code modelos × Sonnet em tudo que importa: duplicata real), 0,82 (papel de parede 2D:
duplicata real), 0,79 (Brandcenter importar × Administração: parentes), 0,76 (Dados Alvos Paralamas × 7 Lagoas:
NÃO é duplicata, mesmo padrão de outro cliente), 0,69 (foguete do Price: duplicata). **Limite escolhido: 0,65**
(`DUPLICATE_MIN_SIMILARITY`, `memoryIndex.ts`). Custo de um falso positivo: uma repetição do create com
`confirmar_nova: true`. Limitação: o par com 0,76 mostra que parentes legítimos acima do limite são recusados
uma vez; é o preço de não deixar duplicata passar. Calibração feita só com a busca lexical, não com a busca nova.

### 10.2 Registro
- 06/12 — Etapa 2 documentada.
- 06/12 — **M7 e M8 feitos.** `memoryIndex.ts`: `similarMemories` e `DUPLICATE_MIN_SIMILARITY`.
  `memory/memoryTools.ts`: `memory_propose` recusa `create` parecido (antes do cofre) e aceita `confirmar_nova`;
  nova ferramenta `memory_search`. O texto do índice compacto cita `memory_search`. 5 testes novos em
  `memoryTools.test.ts`. Suíte `src/main`: 5.835 passam, 1 falha antiga e não relacionada (janela de compactação).
  O seletor matemático não foi tocado. Ferramentas existentes não precisaram de lista de permissão (as MCP de
  memória já entram pelo servidor `memory`).
- Pendente: 4 (mapa de assuntos) e 5 (recentes/importância) só se a medição indicar; medir o total por mensagem
  numa conversa real; build do app de teste para validar.

## 11. Etapa 3 — PO com um cartão por pedido (07/12)

Design: `docs/superpowers/specs/2026-12-07-po-cartao-por-pedido-design.md`; plano:
`docs/superpowers/plans/2026-12-07-po-cartao-por-pedido.md`.

- **Medição real (Windows, 07/12):** na conversa de 6 mensagens (`scripts/replay`), antes de qualquer mudança:
  64 mil caracteres injetados por mensagem em média (conversa real de 04/12); depois das etapas 1–2: 3,5 mil
  (−94%). PO: 8 sessões → **0** (nenhuma das 6 mensagens escreveu arquivo); memorista 3 → 2.
- **O que mudou:** a lista de passos do agente vira o checklist de UM cartão por pedido (`board/pedido.ts`);
  o PO só roda no fim de turno que escreveu (`po/poEscrita.ts`: Edit/Write/MultiEdit/NotebookEdit ou
  `git status` mudou); sem rodada de abertura e sem o portão TypeSafe; instrução < 3.000 caracteres
  (`po/poPedidoPrompt.ts`, teste do teto); resposta `PEDIDO <id>|NOVO | título | resumo | CONCLUIDO`
  ou `FALTA: … [| VOCÊ: …]` (`po/poPedidoVerdict.ts`). Commit autorizado vira rotina por código.
- **Tela:** anel de progresso, "Agora: <passo>", "+ N concluídos"; o cartão escreve "Você precisa: …" ou
  "Falta: …" (antes só no tooltip de "Aguardando você"); detalhe com checklist e "Usou: memórias · skills".
- **Exceção:** lista do Planejador (passos `[id-da-etapa]`) continua um cartão por etapa (placar).
- **Testes:** 7 arquivos e ~76 testes do protocolo antigo do PO removidos (abertura, portão, NOVA/TITULO/
  PENDENTE, padrão de fechamento, cartões de outra conversa, órfãs). Cobertura de retentativa/cooldown/diário
  ficou menor — vigiar.
- **Pendente:** ver a tela na versão de teste antes de publicar; medir o PO numa conversa que escreve arquivos;
  colunas novas (`checklist`, `usou`) na nuvem dependem do app com Postgres criar as colunas.

## 12. Cache e histórico (08/12) — linha de base e andamento

Plano: `docs/superpowers/plans/2026-12-08-consumo-cache-e-ponytail.md`. Medido com
`python scripts/cache-monitor.py --resumo --desde AAAA-MM-DD --minimo N` (lê as transcrições do app em
`claude-accounts`; `--minimo 2` tira as sessões de ajudantes, que têm um pedido só).

**Linha de base (app 0.1.248 + main do Erick, 08/12, conversas desde 01/12):**

| Recorte | Conversas | Pedidos | Mensagens | Pedidos/mensagem | Lido/mensagem | Escrito no 1º pedido (mediana) |
|---|---|---|---|---|---|---|
| Todas as sessões | 1.531 | 2.917 | 1.698 | 1,7 | 170 mil | 6,3 mil |
| Conversas de verdade (`--minimo 2`) | 67 | 1.453 | 234 | 6,2 | 1,23 milhão | 67 mil |
| Conversas longas (`--minimo 5`) | 21 | 1.324 | 185 | 7,2 | 1,53 milhão | 74 mil |

- 1.464 das 1.531 sessões têm um pedido só (provavelmente PO, memorista, Skillado e títulos, ainda não confirmado): uma sessão nova por
  chamada, cada uma escrevendo o próprio prefixo (~6 mil). Fica como alavanca a medir depois (Task 5).
- Quebras de cache no app: 4 em 1.878 pedidos (0,8 M escritos). Não é a causa.
- O que pesa: ler o histórico inteiro a cada pedido (cerca de 6 pedidos por mensagem nas conversas de verdade).

### 12.1 Busca de ferramentas sob demanda (Task 3) — entregue como experimento, desligado

- O CLI embutido (2.1.337) já usa a busca de ferramentas no modo automático; 805 das 830 sessões do app que usam
  ferramentas MCP nunca chamaram `ToolSearch`, ou seja, o prefixo carrega as ferramentas inteiras.
- Forçar (`ENABLE_TOOL_SEARCH=true`) pode encolher o prefixo, mas cada busca é um pedido a mais, e pedidos por
  mensagem já é um dos pesos (6,2 nas conversas de verdade). Por isso NÃO está ligado: só com `AGENTCODE_TOOL_SEARCH=1`,
  na rota Anthropic (`toolSearchEnv`, `src/main/agents/sessionTuning.ts`).
- **Como decidir:** abrir o app com `AGENTCODE_TOOL_SEARCH=1`, usar 5 conversas novas e comparar
  `python scripts/cache-monitor.py --resumo --minimo 2 --desde <dia>` com a base acima. Só vira padrão se o
  escrito no 1º pedido cair 20% ou mais **sem** subir os pedidos por mensagem.

### 12.2 Ponytail automático (Task 4)

- `src/main/plugins/ponytail.ts`: ao abrir o app (em segundo plano, depois da janela), instala o Ponytail na pasta da
  máquina e em cada conta, pelo CLI embutido (`plugin marketplace add DietrichGebert/ponytail` e `plugin install
  ponytail@ponytail`). Já instalado ou desligado pelo usuário: não faz nada. Sem internet: falha em silêncio e tenta na
  próxima abertura.
- Conferido com o CLI real numa pasta descartável: instala, grava `installed_plugins.json` e `enabledPlugins`, e repetir o
  `marketplace add` sai com código 0.
- **Custo a medir:** o Ponytail injeta um texto no início de cada sessão (estimado em 1 a 1,5 mil tokens, não medido). Se as
  sessões de ajudantes (1.464 de 1 pedido desde 01/12) também o carregarem, o custo se multiplica; conferir com
  `--resumo --minimo 1` antes e depois.
- Não testado: abrir o app inteiro e ver o plugin aparecer numa conta nova (só typecheck e testes do módulo).

**Botão nas Configurações (12.2b):** Configurações > Skills > "Usar o Ponytail" (`ponytailLigado`, ligado por padrão). Vale só
para o Agent Code e para conversas novas; desligado, a sessão sobe com `enabledPlugins['ponytail@ponytail'] = false` e o
instalador do boot não baixa nada. O botão não mexe no `settings.json` do Claude Code do terminal. Limite conhecido: se o
Ponytail estiver desligado na configuração global do Claude Code, o botão do app não consegue religá-lo.

**Instalação é do Claude Code (achado da revisão):** o `plugin install` grava na pasta do usuário (`~/.claude`), que o Claude Code
do terminal também lê. Em máquina nova, abrir o app liga o Ponytail lá também, e o botão do app não o desliga lá. A tela diz que
a escolha vale só no Agent Code. Duas instalações ao mesmo tempo (abertura + botão) agora esperam uma pela outra.

### 12.3 Decisões e pendências do plano (08/12)

Plano: `docs/superpowers/plans/2026-12-08-consumo-cache-e-ponytail.md`. Revisão final por um revisor de contexto novo (Opus).

**Decisões tomadas**
- Merge da main do Erick com a 0.1.248 do Matheus: painel da direita, Quadro e abas ficaram com o lado do Erick. Ficaram de fora a
  personalização das abas do topo, o Quadro movível para o painel da direita e o `PainelAssistentes` do Matheus (reaplicáveis de `original/main`).
- Compactação em 200k nos modelos de 1M, ajustável por `AGENTCODE_COMPACTAR_EM` (100k a 500k); não é campo de config, porque isso tocaria sete arquivos sem tela para editar.
- Busca de ferramentas sob demanda: entregue desligada (`AGENTCODE_TOOL_SEARCH=1`); decidir só depois do A/B da seção 12.1.
- Botão do Ponytail como chave `ponytailLigado` aplicada na sessão, sem gravar no `settings.json` do terminal.

**Pendências (nada disso está corrigido)**
- Medir a compactação em 200k numa conversa longa do app (`--resumo --minimo 2`) e fazer o A/B da busca de ferramentas.
- PO (`po/poAgentQuery.ts:109`) e monitor de tarefas (`tarefas/rodadaMonitor.ts:112`) carregam o Ponytail mesmo com o botão desligado.
- Quem desinstala o Ponytail pelo terminal pode vê-lo reinstalado a cada abertura, se o CLI remover a chave em vez de gravar `false` (não conferido).
- Sem internet, cada conta repete `add` + `install` (até 120 s cada, em segundo plano); parar na primeira falha.
- O teto de adiamento do handoff (`stageCompaction.ts`) continua em 600k com a janela em 220k; o comentário da linha 9 ainda diz "500k".
- Sessão que sobe antes da config carregar ignora o botão desligado.
- Conversa já acima de 200k ao atualizar o app: não verificado se compacta no próximo pedido.
- 1.464 sessões de um pedido só desde 01/12 (provavelmente PO, memorista, Skillado, títulos): não confirmado o que são; próxima alavanca.
- Testes: 7 falhas que já existiam (4 por permissão de link simbólico no Windows; `promptBudget`, `postgresSessionTransfer` e `officeScreens` falham igual em `origin/main` e `original/main`).

### 12.4 Comparação app × terminal no mesmo projeto (08/12)

Medido com `python scripts/cache-monitor.py --resumo --origem app|cli --projeto C--projects-agent-code --minimo 2 --modelo opus --primeiras N`
(Opus, projeto `agent-code` e o worktree dele, só as N primeiras mensagens de cada conversa, para igualar o crescimento do contexto).
O "custo estimado" é `entrada + 0,1×lido + 1,25×escrito + 5×saída` (razões da tabela de preços da API; plano de assinatura pode contar diferente).

| Por mensagem | App, 5 primeiras | Terminal, 5 primeiras | App, 10 primeiras | Terminal, 10 primeiras |
|---|---|---|---|---|
| Conversas / mensagens | 4 / 16 | 5 / 21 | 4 / 22 | 5 / 31 |
| Pedidos | 5,5 | 10,4 | 6,8 | 8,6 |
| Lido do cache | 676 mil | 1,79 milhão | 1,09 milhão | 1,67 milhão |
| Saída | 2,4 mil | 8,2 mil | 2,6 mil | 6,8 mil |
| Custo estimado | 127 mil | 273 mil | 176 mil | 240 mil |
| Escrito no 1º pedido (mediana) | 75 mil | 59 mil | 75 mil | 59 mil |

- Sem o corte, o terminal parece muito pior (3,8 milhões lidos por mensagem), mas isso vem de uma conversa de 2.520 pedidos que chegou a ~960 mil de contexto, não da ferramenta.
- No recorte justo, o app gasta menos **por mensagem** (menos pedidos e menos saída) mas começa cerca de 16 mil tokens mais pesado (prefixo do app).
- **Limite da conclusão:** amostra pequena (4 a 5 conversas) e as tarefas não são iguais: o terminal fez trabalho de engenharia em várias etapas por mensagem. Por mensagem não é por tarefa. Decidir "onde editar" por custo exigiria uma tarefa pequena e idêntica rodada nos dois lados.
