# Agent Code — memória e pendências (atualizado 02/12/2026)

Tudo commitado e no GitHub privado: github.com/erickxc/agent-code (branch main). Push com a conta erickxc (`gh auth switch -u erickxc`, depois voltar para a conta do trabalho).

## ⚠️ Estado em 07/12 — trabalho mais recente (leia antes do resto, que é de 02/12)

**Redução do consumo de tokens das injeções (Memórias, docs do projeto e Skillado).** Detalhe completo, medições,
como desfazer e pendências em **[REDUCAO-CONSUMO-INJECOES.md](REDUCAO-CONSUMO-INJECOES.md)** (seções 8 e 9).
- Código na branch `reducao-consumo-injecoes` de erickxc/agent-code (commits 73aac262 e a912842b). **Não está na
  main** e **não foi publicado** release. Base: main do Matheus 0.1.229.
- Instalador Homol do Mac gerado e instalado em 07/12 (não publicado). Inclui também trabalho local não commitado.
- **Pendente:** (1) investigar o consumo das sessões auxiliares do PO e do memorista (só leitura primeiro);
  (2) medir o total antes/depois numa conversa real; (3) decidir o merge na main; (4) `sync-memorias` T4–T6.
- Os números de versão abaixo (0.1.217/0.1.218) são de 02/12 e estão desatualizados.

## Estado em 07/12 (leia primeiro)

- **Branch `reducao-consumo-injecoes` (erickxc/agent-code):** injeções −94% por mensagem; PO com um cartão por pedido
  (checklist, anel, PO só em turno que escreveu, instrução < 3 mil); "Você precisa / Falta" escrito no cartão; negrito +
  sino no quadro (modelo do Orca). Detalhes: `docs/REDUCAO-CONSUMO-INJECOES.md` §11. Ainda não juntado na main nem publicado.
- **PRÓXIMO (no Mac):** commitar e dar push do redesenho de tela que está só no Mac sem commit (sync, redesenho da UI,
  toggles Skillado/Memórias) — de preferência num branch próprio (ex.: `redesenho-ui`). Depois, no Windows, juntar com
  `reducao-consumo-injecoes`.
- **FEITO em 07/12 — tarefas com worktree e GitHub** (spec `docs/superpowers/specs/2026-12-07-tarefas-worktree-design.md`,
  plano `docs/superpowers/plans/2026-12-07-tarefas-worktree.md`): campo `tarefa` na conversa (sem migração); botão ⎇+
  "Nova tarefa" no projeto (nome ou issue do GitHub) cria `<projeto>.tarefas/<slug>` na branch `tarefa/<slug>`; o agente
  roda na pasta da tarefa (cai na do projeto se a pasta sumiu); barra lateral com as tarefas antes das conversas (estado
  e PR); menu: Abrir PR (push + PR), Juntar na main, Abrir a pasta, Remover; estado do PR a cada 5 min com PR aberto.
  Código: `src/shared/tarefaWorktree.ts`, `src/main/worktrees/`, `src/main/github/pulls.ts`,
  `src/renderer/src/components/SidebarTarefas.tsx`, `NovaTarefaDialog.tsx`, `src/renderer/src/tarefas/`.
  **Falta (etapa 2):** criação automática ao escrever; estado "em revisão" pelo último pedido concluído; negrito de
  novidade na linha da tarefa; aviso na tela quando a pasta da tarefa sumiu; ver na versão de teste.
- **Pendente do quadro:** tirar etiquetas "PO/Revisou/Corrigiu" da frente do cartão (esperando o redesenho); ver a tela
  na versão de teste antes de publicar; medir o PO numa conversa que escreve arquivos.

## Estado em 02/12, meio-dia (leia primeiro)

- **Versões:** oficial deste PC atualizado para a **0.1.217** às 11:46 (Matheus, com a nossa 0.1.216 junta).
  Código numerado **0.1.218** (traz o botão "forçar atualização" do Matheus) e enviado para a branch `homol` de
  `MatheusLarcher/agent-code` (02/12, pedido do Erick). **Sem release ainda** (nem instalador da Homol).
- **O que entra na 0.1.218:** projeto de repositório renomeado achado sozinho; migration 19 (versões antigas não abrem
  o banco); aviso "pasta não localizada" que reconfere; travada falsa de janela minimizada; tela das contas; tokens
  com o detalhe do cache; 1ª mensagem sem esperar o Claude confirmar as skills; Skillado em cascata (conta antes do
  modelo, `docs/SKILLADO.md` versão 3).
- **⚠️ Antes de publicar a 0.1.218 (release):** a migration 19 faz **toda versão até a 0.1.217** recusar o banco da
  nuvem assim que a 0.1.218 se conectar. Publicar a Homol e o oficial juntos (ou o Matheus juntar a homol na main e
  publicar no mesmo dia) e combinar com ele o número 19.
- **Checklist do oficial 0.1.217:** `docs/CHECKLIST-0.1.217.md` (primeira conferência feita às 11:50).
- **Pendências, em ordem:**
  1. Release da 0.1.218 (Homol + oficial juntos, por causa da migration 19).
  2. Medir na 0.1.218: tempo da 1ª mensagem (meta ~1,5 s), parte do Skillado que vai ao modelo (meta ~50%), se o
     "calado" deixa de indicar skill que o agente usou, custo real (`tokensDetalhe`).
  3. Ver na tela: contas (nome escrito, quadro com 2 etiquetas) e a etapa "Decidido sem o modelo" do Skillado.
  4. Engasgo de 2,2 s ao salvar (11:25) e trocas de conta sozinhas (11:09–11:29): ver se repetem na 0.1.217.
  5. Sincronização: conversa continuar no outro PC sem cópia manual; trava de conversa aberta em 2 PCs; aviso na
     hora em vez de até 10 min.
  6. PO: fila sem perda, pedido ↔ cartão, WSJF na tela, papel de especialista, quadro estreito, linha de base Neon.
  7. Com calma: as 7 melhorias da tela inteira.
  8. Skillado: semear o corte do "calado" com o registro de decisões (hoje as 20 primeiras mensagens de cada abertura
     vão ao modelo).

## Conferido em 02/12 (manhã, Windows)

- **Versões em uso:** a Homol 0.1.216 só foi aberta às 08:30, sem conversa. O uso de hoje foi no oficial **0.1.213**,
  que não tem Skillado nem registro de decisões. A **0.1.217** (Matheus, com a nossa 0.1.216 junto) já está baixada
  e extraída no oficial; entra no próximo "Atualizar". Por isso ainda **não dá para medir** o Skillado e a CPU das
  correções de ontem: não houve uso real numa versão que as tenha.
- **Prova de que versões diferentes confundem as medições:** no oficial 0.1.213, a lista de skills ainda leva
  2,3–4,1 s por mensagem hoje (`turn-timing` → `skillCatalog`); na Homol 0.1.214 já era 0,1 s.
- **Busca de memórias mais lenta (01/12):** quando a IA decide, a busca leva ~7,3 s (só a chamada da IA ~5,7 s,
  registro de decisões 16:30–16:58). Na 0.1.214 a IA decidiu em 25 de 42 buscas porque a regra "certeza só com
  ligação ao pedido" manda mais casos para ela (nos 81 pedidos: 26 → 35). Somado a isso, versões diferentes no
  mesmo dia.
- **Neon:** o Erick trocou a senha em 01/12; o oficial grava na nuvem normalmente hoje (nenhum erro de login).
- **Junção medstone → edgestone:** já tinha sido aplicada (34 memórias aposentadas), mas 11 ficaram ativas nas duas
  pastas, com o mesmo texto (provável volta pela sincronização de uma versão antiga). As 11 de `medstone/` foram
  aposentadas em 02/12 pelo caminho normal do app; nada apagado.
- **PO, o que falta do plano de 30/11:** feito — linha de base (só este PC), retomada só com aprovação, conclusão só
  com evidência, revisão dos "espera você" com memórias e aviso antes de rodar, métricas de fluxo (parado há N dias,
  limite em Fazendo), tokens no registro. Falta — fila sem perda (um registro por pedido), ligar pedido a cartão por
  palavras + sentido, calibrar o WSJF com o Erick e pôr na tela, papel de especialista com autonomia em
  Configurações (desligada), tela do quadro (lista agrupada no painel estreito), linha de base também no Neon.
- **Feito em 02/12 (manhã), ainda sem push nem versão:** acha o clone de repositório renomeado pelo endereço antigo +
  primeiro commit (`acharPastas.ts`); migration 19 trava versões antigas fora do banco (combinar o número com o
  Matheus antes de publicar; o oficial dele para até ele publicar a versão com ela); aviso "pasta não localizada"
  reconfere quando o cwd da conversa muda (caso do brandcenter); medidor de travadas ignora janela minimizada
  (registro falso de 6,6 min); contas mais claras (nome da conta em uso escrito, quadro só com "nesta conversa" /
  "trabalhando", sem cota vira aviso). Visual das contas **não visto** na versão de teste (RAM em 85%).
- **Achados para investigar:** salvamento segurando a tela 2,2 s e 1,5 s (11:25); três trocas de conta sozinhas entre
  11:09 e 11:29 (limite de verdade ou troca à toa?).

## Feito em 01/12 (noite) no Mac — pendências do relatório

- **Medição das 3 mudanças da busca (81 pedidos do Mac):** tema certo 88,9% (igual), omissões 4→3/45, sem injeção
  certo 26→25/36, IA 26→35/81 (a "certeza só com ligação ao pedido" manda mais casos para a IA). Acerto mantido.
- **1. Marcas de anexo fora da busca:** `semMarcasDeAnexo` (`escolhaNova.ts`) tira `{{midia:N}}` e `[Anexo: …]` do
  pedido e da conversa antes de buscar.
- **2. Tema preso:** `descida.ts` devolve `temaDaMensagem` (só fica guardado tema de palavra escrita NA mensagem) e
  `soltouTemaDaConversa` (tema guardado é solto quando nenhuma das candidatas da busca é dele). Testes novos.
- **3. Skillado não segura a mensagem:** `ESPERA_SKILLADO_MS` 2.500 → 300 ms; a indicação que chegar depois vai pelo
  gancho nas próximas chamadas (já existia). Ganho esperado ~2,2 s por mensagem; **não medido no uso real**.
- **8. Mac esquentando:** as 4 pulsações por `box-shadow` (`crew-minipulse`, `main-tab-pulse`, `board-pulse`,
  `board-spine-breathe`) passaram para opacidade/transform; todas as animações pausam com a janela fora de vista
  (`html[data-janela-oculta]`, `main.tsx`). **Faltam:** os brilhos por `background-position` (`chat-live-shim`,
  `sk-shimmer`) e medir a CPU antes/depois com um agente trabalhando.
- Teste `app_rodar_como_admin` só roda onde a ferramenta existe (no Mac não há elevação; falhava antes).
- **4. Recusas "memória já existe":** o bibliotecário criava o catálogo de temas (`bibliotecario/temas.md`) toda
  passada quando ele já existia no banco (aposentado ou recém-chegado de outro PC). Agora confere o banco pelo caminho
  (`caminhoOcupado`) antes de criar. As 64 recusas do oficial vieram da 0.1.213, que não tem a correção da
  sincronização de 01/12 (só a Homol 0.1.214); as 18 de "memória ausente" convergem na rodada seguinte.
- **5. Tokens:** Skillado grava `tokens` em `skill.escolha`; PO grava `po.chamada` (provedor, estado, tokens) no
  registro de decisões.
- **Brilhos:** `chat-live-shim` (o "pensando…") virou pulso de opacidade; `sk-shimmer` (carregamento) desliza por
  transform num pseudo-elemento. Nenhuma animação infinita do app repinta mais a cada quadro. **Falta medir a CPU.**

## Estado em 01/12, fim do dia (leia primeiro)

- **Versões:** Homol **0.1.214** publicada e instalada (já com a main do Matheus 0.1.212–0.1.213 junto). Oficial
  **0.1.213** instalado neste PC, com a sincronização da nuvem ligada. Homol, nuvem e oficial conferidos iguais
  (23 conversas, 52.915 trechos, 304 memórias, 696 cartões, 42 tarefas).
- **Relatório do dia:** `docs/USO-2026-12-01.md`. Resumo: nenhum erro de turno nem falha de gravação; PO com bem
  menos vai e vem (12 × 54); lista de skills 2,8 s → 0,1 s. Problemas: escolha de tema e busca 2,5× mais lenta.
- **Pendências novas, por impacto (do relatório):**
  1. Busca por palavras ignorar marcas de anexo (`{{midia:N}}` vira "midia" e puxa um projeto de cliente).
  2. "Conversa mantém o tema": às 16:31 um tema errado (vindo de palavras da conversa) ficou preso por 5 buscas.
     Conferir de onde veio o `temaPor` desse caso e só herdar tema que veio de palavra do usuário; soltar quando
     a busca discordar com folga. O caso Lens/Zabbix (instância de teste) ainda não teve uso real com a correção.
  3. Skillado não segurar a mensagem (+2,5 s; envio 3,1 s → 5,1 s). O agente não abriu sozinho nenhuma skill
     indicada (0 de 5); o usuário fixou 3.
  4. Sincronização: casar memórias pelo caminho antes de inserir (rajadas de 54 + 146 recusas, sem perda).
  5. Gravar tokens do Skillado e do PO.
- **Com o Erick:** trocar a senha do banco da nuvem (Neon). **Com o Matheus:** juntar a homol 0.1.214 na main.
- Continua valendo o "Estado em 01/12, manhã" abaixo (medições no Mac pendentes).

## Estado em 01/12, manhã

- **Versões:** Homol **0.1.211** publicada e instalada no Windows (pré-lançamento v0.1.211-homol). O Matheus juntou
  a homol até a 0.1.210 na main dele e publicou o Agent Code original **0.1.211** (Latest).
- **Feito hoje:** painel Memórias virou árvore em miniatura (ícones, passo aceso, memórias com tipo/nível/nota);
  barra amarela para projetos e conversas de outro PC (no lugar da etiqueta); seção 6 de
  `orquestracao/ARQUITETURA-BUSCA.md` com todas as bibliotecas e cálculos da árvore; nomes de cliente e do usuário
  tirados dos comentários e testes. Ainda **sem release**: a seção 6 (chega na 0.1.212).
- **Versão de teste:** `AGENT_CODE_DEV_DATA_DIR=%LOCALAPPDATA%\agent-code-dev` + `npx electron-vite dev
  --remoteDebuggingPort 9333`; tem cópia das memórias da Homol. Mudança de tela: mostrar lá antes de publicar.
- **Medir no Mac (81 pedidos conferidos):** a palavra do catálogo de temas escrita na mensagem agora decide o tema
  (`descida.ts`, 01/12: "o banco do ITP" numa conversa de 2D Lens ia para 2d-lens). Conferir que o tema certo
  não cai abaixo de 88,9% (`scripts/arvore/medir-descida.ts`).
- **Certeza só com ligação ao pedido** (`descida.ts`, `LIGADA_AO_PEDIDO = 20`, 01/12): a árvore só decide sozinha
  uma memória que esteja entre as 20 primeiras do pedido sozinho (palavras ou sentido), quando o pedido tem palavra
  própria. Diagnóstico: numa mudança de assunto, o token do Zabbix saiu com chance 0,805 para "eu tenho skill de banco
  de dados?" estando em 159º de 281 pelo pedido (a chance vinha da conversa, peso 0,75, e do nível "fast" por uso).
  Medir nos 81 do Mac: quantas decisões sozinhas viram IA e se o acerto cai. `scripts/arvore/diagnosticar-conversa.ts`
  refaz uma conversa real do Monitor.
- **A conversa mantém o tema** (`temaDaConversa`, `escolhaNova.ts`/`descida.ts`, 01/12): tema decidido por palavra do
  usuário fica para as próximas mensagens (D32), até outra palavra de tema. Só na memória do processo (some ao reabrir).
  Medir nos 81 do Mac junto com as outras duas mudanças.
- **Ideia:** o bibliotecário auditar o registro de uso e apontar memórias mandadas sem ligação com o pedido.
- **Ainda vale** a lista "Pendências novas (30/11, noite)" abaixo. Itens 9 (junção) e o 2º do "Outros" (0.1.210 no
  Windows) já andaram: a 0.1.210+ está no Windows; a junção no banco continua por aplicar.

## Feito em 30/11 (noite) e 01/12 (madrugada) no Mac

Ainda **sem versão nova**: o código está na main, mas a última versão publicada continua a 0.1.209. O app do Mac
foi gerado à mão (`npm run package:mac`) e copiado para Aplicativos; o Windows só recebe isto na 0.1.210.

### 1. Painel "Memórias" fixo no fundo da barra lateral (commit f43af2d)

- **Antes:** o passo da busca de memórias aparecia embaixo do nome da conversa, na lista, e sumia 6 s depois.
- **Agora:** um painel fixo no fundo da barra lateral, como um módulo de configurações, mostra **uma linha só**:
  o nome da conversa (cinza) e o passo atual (roxo) — "tema gabarito", "olhando nível curto", "achou 2 memórias".
  A cada passo novo a linha antiga sobe e some e a nova entra por baixo (~0,3 s); passo repetido não troca.
  Durante a busca um ponto roxo pisca ao lado do título. Terminada a busca, o resultado fica 6 s e o painel volta a
  "aguardando uma mensagem". Com "reduzir movimento" do Mac, troca sem animação.
- Código: `src/renderer/src/components/PainelMemorias.tsx` (painel e transição), `buscaAoVivo.ts` (`useBuscaAtual`:
  o passo mais recente de qualquer conversa, só buscas de mensagem), estilos em `styles.css`.

### 2. Conversas entre PCs (commit 34b1f4c)

O pedido: **continuar no Mac uma conversa começada no Windows (e vice-versa)**, já que os dois usam o mesmo banco.

- **O problema:** a pasta de cada projeto é gravada por PC (`project_devices`). No Mac, as 22 conversas do Windows
  (pastas `C:\projects\…`) chegavam sem pasta (cwd vazio) e a tela **descartava** esse grupo
  (`storage.ts`, `filter((row) => row.cwd)`): o app parecia vazio com o banco conectado.
- **Agora:**
  - O banco devolve, para a conversa sem pasta neste PC, a pasta dela no outro PC (`remotePath`, só leitura:
    `conversationScope.ts` tira o campo antes de gravar; nunca vai para o banco).
  - A barra lateral mostra **um projeto por pasta do outro PC** (nome da pasta de lá, etiqueta "outro PC"), por
    último na lista; o sandbox de lá vira um grupo "Sandbox". Sem pasta aqui não há nova conversa, planejamento nem
    logo nesses projetos. Código: `src/renderer/src/outroPc.ts`.
  - **Vínculo automático:** a identidade do projeto sai do git (endereço do repositório + primeiro commit;
    `projectIdentity.ts`), então um clone do mesmo repositório aqui tem o mesmo `projectId` que lá. O app procura nas
    subpastas de `~/projetos`, `~/Projects`, `~/code`, `~/dev` e `~/Documents/GitHub`
    (`src/main/persistence/acharPastas.ts`) e, achando, vincula sozinho: o projeto vira normal.
    Medido no Mac real: medstone e carteira-web foram achados e vinculados sozinhos.
  - **"Selecionar pasta"** (aviso na conversa sem pasta) diz qual era a pasta no outro PC e leva junto as outras
    conversas do mesmo projeto que estavam sem pasta aqui ou na mesma pasta que sumiu.
  - **A pasta escolhida vale** (decisão do Erick, 01/12): quando a pasta não bate pelo git (repositório renomeado,
    remote diferente, pasta sem git), a gravação **não é mais recusada**. A conversa mantém a identidade que já tinha
    (a mesma nos dois PCs) e cada PC grava a pasta dele (`writeQueue/conversationWrite.ts`). Era isso que deixava a
    conversa do edgestone em "não salvo" (65 recusas seguidas no `fila-gravacao.log`).
  - A Central (sem pasta) fica fora do filtro por pasta e da contagem por projeto, senão cairia nesse grupo.
- Testes novos: `acharPastas.test.ts`, `outroPc.test.ts` e, com PostgreSQL real, "projeto sem pasta em B" em
  `conversationScope.test.ts` (B vê a pasta de A e, ao gravar, ela não vai para o banco).

### 3. Juntar medstone e edgestone (repositório renomeado em 01/12)

- **Feito (arquivos locais do Mac):** o histórico das sessões do agente e as 12 memórias do Claude Code de
  `~/.claude/projects/-Users-…-projetos-medstone` foram **copiados** (não movidos) para a pasta do edgestone. Sem
  isso, as conversas do medstone não retomam a sessão na pasta nova.
- **Falta aplicar no banco:** `scripts/banco/juntar-projetos.ts` (pendência 9 abaixo). Move as memórias de
  `medstone/` para `edgestone/` com `tema: edgestone` (cria a nova e aposenta a antiga pelo caminho de gravação do
  app; nada é apagado), faz os projetos com pasta medstone (o `medstone-main` do Windows e o do Mac) abrirem em
  `~/projetos/edgestone` neste PC e passa cartões do quadro e tarefas para a pasta nova. Testado numa cópia do backup
  de 30/11 21:40 num Postgres local: 45 movidas, 45 aposentadas, projeto apontando para edgestone, nenhuma memória com
  `tema: medstone`. Sem `--aplicar` só mostra; com o app aberto recusa gravar. Como rodar: topo do arquivo.

### 4. Outros

- **Dois "Agent Code" no Mac:** o segundo era a cópia do build em `dist/mac-arm64/`, que o Spotlight e o Launchpad
  indexam como app. Foi apagada; cada `npm run package:mac` recria: apagar depois de copiar para Aplicativos.
- **Restaurar backup da nuvem num Postgres local** (para testar scripts): o `pg_restore` direto falha com
  `unrecognized parameter "pg_attver"` (parâmetro do Neon). Funciona gerando o SQL e tirando essas linhas:
  `pg_restore -f - --no-owner --no-acl <dump> | grep -v "SET (pg_attver=" | psql …`.
- Testes que falham **antes e depois** destas mudanças (não são delas): `postgresContextHistory.live` (2) e
  `postgresTelemetryBatch.live` (1) com PostgreSQL 18 local. Intermitentes na suíte completa, passam sozinhos:
  `sessionTasks.test.ts`, `HandoffDialog.send.test.tsx`.
- **Pendências que saem daqui:** gerar a 0.1.210 para o Windows (até lá ele mantém a trava antiga: conversa
  vinculada aqui a uma pasta diferente pode voltar a "não salvo" se continuada lá); depois dela, conferir no Windows
  as conversas criadas no Mac (aparecem como "outro PC") e escolher a pasta uma vez. O vínculo automático não acha
  repositório renomeado (o endereço muda a identidade): nesses casos, escolher a pasta uma vez.

## Estado em 30/11, noite

- **Versão:** Homol **0.1.209** (pré-lançamento v0.1.209-homol em MatheusLarcher/agent-code, branch `homol`).
- **Banco deste PC + nuvem em paralelo** (novo na 0.1.209): Configurações › Dados › "Sincronizar com a nuvem".
  Relatório completo: [`SINCRONIZACAO-NUVEM.md`](SINCRONIZACAO-NUVEM.md); técnico em `postgresql-persistence.md`.
  A base do Windows foi juntada com a nuvem na mão em 30/11 (18 + 2 → 19 conversas nos dois lados;
  20.961 itens subiram, 556 desceram, 4 min; segunda rodada 2,7 s sem nada a fazer).
- **Como o app se comportou em 30/11:** [`USO-2026-11-30.md`](USO-2026-11-30.md).

### Pendências novas (30/11, noite), em ordem

1. **Trocar a senha do Neon** (P54) — a sincronização agora usa a conexão o tempo todo.
2. **Lista de skills montada antes de cada mensagem:** 2,8 s na mediana, 13 s no p90, 87 s no pior caso
   (aviso "native registry omitted expected skills"). Montar uma vez e reaproveitar; corrigir a pasta que o CLI não lê.
3. **2 memórias com o mesmo `rel_path` e ids diferentes** nos dois bancos: a sincronização recusa juntar
   (`memory_entries_rel_path_key`) e cada lado fica com a sua. Decidir a regra (manter a mais nova por caminho).
4. **Conferir se o congestionamento das 08:48 (89 dispensas, fila de 5.357 consultas) e o vai e vem de cartões
   das 10:04–10:59 aconteceram antes das correções da 0.1.205/0.1.206** — se depois, reabrir.
5. **Guardar em arquivo as linhas do console** (busca de memória, skills, PO, resumo de contexto) e os tokens dos
   ajudantes (o PO não registra) — sem isso o relatório diário não mede essas partes.
6. **Banco interno fechado sem shutdown limpo** em 2 atualizações (09:53 e 11:41) e processo principal em 2 GB:
   acompanhar.
7. **Sincronização:** mesma conversa ao mesmo tempo em dois PCs não é protegida (leases por banco); até 10 min para
   ver o que outro PC fez (LISTEN na nuvem se precisar de tempo real).
8. **Mac esquenta com agente trabalhando (medido em 30/11–01/12, Mac 0.1.209):** com agentes rodando, o processo
   que desenha a tela fica em ~30% de CPU e o da placa de vídeo em ~30%, sem parar; com nenhum agente trabalhando,
   0,6% e 0% (processo principal sempre 0–5%). Causa provável: animações infinitas que repintam a cada quadro
   (`box-shadow`/`background-position`): `chat-live-shim` (chatLook.css), `crew-minipulse`, `main-tab-pulse`
   (mainTabs.css), `board-pulse`, `board-spine-breathe`, `sk-shimmer` (styles.css). Correção proposta, ainda não
   feita: passar para `opacity`/`transform` em pseudo-elemento e pausar as animações com a janela fora de foco;
   medir antes/depois com um agente trabalhando.
9. **Junção medstone → edgestone no banco** (repo renomeado em 01/12): `scripts/banco/juntar-projetos.ts` está
   pronto, mas **não foi aplicado** — as 46 memórias seguem em `medstone/` e só a nota do rename está em
   `edgestone/`. Precisa do app fechado.

## Estado em 30/11, tarde

- **Versão:** Mac na **0.1.201** (`npm run package:mac` → `dist/AgentCode-mac-arm64.dmg`). Windows/Homol:
  **0.1.201** publicada em 30/11 (release v0.1.201 em erickxc/agent-code) e instalada no PC do Windows.
- **Seleção de memórias:** árvore em degraus decide sozinha em ~2 de cada 3 mensagens; Sonnet só na dúvida.
  Como funciona: [`orquestracao/ARQUITETURA-BUSCA.md`](orquestracao/ARQUITETURA-BUSCA.md). O que foi feito
  de 28 a 30/11: [`orquestracao/FIM-DE-SEMANA-2026-11-28-a-30.md`](orquestracao/FIM-DE-SEMANA-2026-11-28-a-30.md).
- **Pendências em ordem de prioridade:** [`orquestracao/CHECKLIST.md`](orquestracao/CHECKLIST.md) (topo).
- **Banco:** o app do Mac está no Postgres na nuvem (Neon). As memórias do Claude Code que faltavam
  subiram em 30/11 (D86). Trocar a senha do Neon continua pendente (P54).
- **Para conferir no uso:** aba Memórias → painel "Começar a responder" (média antes das mudanças de 30/11:
  14,1 s) e a linha "Achou N memória(s)…" embaixo de cada mensagem.

## Backlog pedido pelo Erick em 30/11 (Windows, Homol 0.1.201)

Em ordem. Feito na 0.1.202: legenda da aba Memórias atrás de um botão "?", sem a linha de chance (0,8…);
atualização automática da Homol (item 4); conta padrão com o consumo de quem está logado; sem aviso de GPT sem GPT.

**Feito em 30/11 depois da 0.1.202 (vai na 0.1.203):** item 2 — causa achada e corrigida: a faxina de concluídos do
quadro rodava em paralelo a cada leitura (5.357 dispensas repetidas na fila do banco ao abrir; teste: 66 → 6);
o "Não foi possível atualizar as memórias deste turno" é esse bloco falhando ao ler o banco engarrafado; itens 3 e
11 (etiqueta do banco + aviso sem nuvem); item 5 (bloco único de memórias, caminho e tempo no balão, clique abre no
Preview, histórico da conversa lido do disco); item 6 (Usar nesta conversa no quadro de energia); item 7 (logo do
projeto pelo botão direito); item 8 (Permitir tudo ligado + Desligar); item 9 (ajuda das memórias com a história
do estudo); item 13 (Organizar agora; depois de atualizar, a passada já roda 5 min após abrir). **Falta:** item 1
(Neon, depois da troca de senha), item 10 (teste de quem nunca usou e importadores), item 12 (PO), conferir no uso
real se a lentidão ao abrir sumiu e o caso do Yann (logs dele).

Fora do backlog, à espera de resposta do Erick: 7 melhorias da tela inteira (barra de status única no rodapé,
"Chats" só com conversas sem projeto, painel da direita fechado por padrão, vermelho só para alerta, paleta de
comandos Ctrl+K, revisão dos arquivos alterados com "desfazer", voltar a um ponto anterior da conversa).

1. **Juntar Neon e banco local antes de conectar a Homol (P52).** A Homol do Windows está no banco local; ligar
   "PostgreSQL na nuvem" faz escolher um lado só (o outro vira backup). Ler os dois sem mudar nada, trazer o
   que só está no Neon sem duplicar, depois conectar com "manter este PC". Trocar a senha do Neon antes (P54).
2. **"Não foi possível atualizar as memórias deste turno" e lentidão ao abrir.** Log do banco local às 08:48:
   5.357 pedidos esperando para 3 conexões; "Começar a responder" 30,7 s (média antes: 14,1 s). Achar quem
   dispara os pedidos ao abrir (importação automática, adoção das memórias, 1ª passada do bibliotecário).
   - **Yann (30/11): baixou a Homol 0.1.201 no Windows e o app parou de responder.** A conferir quando chegarem
     o zip dos logs (`%APPDATA%\agent-code-homol\logs`, `agent-code-local\logs`, `*.log`) e a RAM do PC dele:
     instalou por cima de outra Homol ou do zero? o Agent Code original estava aberto junto? travou ao abrir,
     na 1ª mensagem ou depois? Suspeitas, nenhuma confirmada: o mesmo engarrafamento do banco ao abrir (este
     item) e falta de memória (a Homol 0.1.201 usa ~2,4 GB; a 1ª abertura baixa e carrega o modelo de ~470 MB).
     Saída de emergência: reinstalar a 0.1.197 por cima (mantém conversas e memórias).
   - **Contas (30/11, conversa parou):** a conta padrão do app é o login do Claude Code deste PC (`~\.claude`),
     não uma conta fixa; a linha mostrava "negocios" com os números da dev.itp (5 h 100%, semana 78%, mesmos
     resets) e a conversa parou no limite. A credencial da pasta padrão mudou às 09:32 (login trocado no Claude
     Code). Corrigir: o nome da conta padrão tem que vir de quem está logado de fato, e avisar quando o login do
     Claude Code muda por fora.
   - **Aviso do GPT sem GPT ligado:** com a conta Claude no limite, o PO e o memorista tentam o GPT Luna e mostram
     "GPT Luna indisponível…" a cada rodada, mesmo sem GPT conectado. Sem GPT conectado, não tentar nem avisar.
3. **Etiqueta do banco** embaixo do campo de mensagem: "Banco: este PC" / "Banco: nuvem" (vermelha sem
   conexão); o clique abre Configurações › Dados.
4. **Atualização automática da Homol — feito em 30/11 (0.1.202).** Pré-lançamento `vX.Y.Z-homol` em
   `MatheusLarcher/agent-code` (branch `homol`), Homol lendo só o canal `homol`; o Agent Code original só lê a
   "Latest". Passo a passo de publicação em `docs/HOMOL.md`. Quem está na 0.1.201 ou antes instala a 0.1.202
   à mão uma vez.
5. **Histórico embaixo das mensagens** ("Achou N memória(s)…"): só as 100 últimas buscas de todas as conversas
   são carregadas e a busca é ligada à mensagem pelo texto. Ligar pelo id da mensagem, carregar o histórico da
   conversa aberta e redesenhar o visual. **Tooltip na memória:** na conversa, ao passar o mouse numa memória
   que a busca trouxe, mostrar o caminho percorrido até ela (palavras-chave → tema → degrau em que foi achada,
   ou "a IA escolheu") e o tempo que levou para achá-la. **Um bloco só:** hoje aparecem dois ("N memórias neste
   turno", com "Mostrar na pasta", e "Achou N memórias… ver busca"); juntar numa linha que abre a lista, e **clicar
   numa memória abre o arquivo dela no Preview** (`openInPreview` de `preview/PreviewContext.tsx` já abre
   markdown; conferir se o Preview aceita a pasta de memórias, que fica fora da pasta do projeto). A árvore da
   busca continua no "ver busca".
6. **Trocar de conta pelo quadro de energia:** "Usar nesta conversa" em cada linha (mesma troca de
   `useAccountActions`), desativado com o motivo quando a conta não tem cota (ex.: 7 dias 100% usados).
7. **Logo do projeto:** "Trocar logo…" no projeto e voltar ao automático (hoje só o ícone achado na pasta).
8. **Etiqueta "tudo liberado" / "conectado"** no topo da conversa: melhorar o visual e deixar claro o que
   significa ("Permitir tudo" ligado = o agente age sem pedir aprovação), com acesso rápido para desligar.
9. **Botão "Como funcionam as memórias"** dentro do app: explicação detalhada, em linguagem simples, do
    memorista (o que grava e quando), do bibliotecário (o que organiza de hora em hora e o que nunca faz) e da
    árvore de decisão (palavras-chave → tema → degraus → IA só na dúvida), com exemplos tirados das memórias
    do próprio usuário. Base: `orquestracao/ARQUITETURA-BUSCA.md`. Abre pela aba Memórias e por Configurações ›
    Memorista; o texto mora num arquivo do app, para ser atualizado junto com o código. Tudo bem detalhado e
    com **a história do estudo**: como era no começo (seleção só com o Haiku), quando começamos a mexer, cada
    etapa do percurso (o que foi tentado, medido, descartado e por quê — D24 em diante no `REGISTRO.md`, o
    fim de semana em `FIM-DE-SEMANA-2026-11-28-a-30.md`) e como está agora, com os números de cada fase
    (acerto, memórias que ficaram de fora, tokens e tempo).
11. **Aviso ao abrir sem banco na nuvem:** se o app abre sem PostgreSQL na nuvem conectado, um aviso rápido
    (não bloqueia o uso) explica que conversas e memórias ficam só neste PC, com "Conectar" (Configurações ›
    Dados) e a caixa "Não mostrar mais" (guardada na configuração do app). Fazer junto com a etiqueta do banco
    (item 3). Cuidado: o aviso não pode levar a ligar a nuvem sem antes juntar os dois lados (item 1).
12. **PO como especialista em projetos e governança** (pedido do Erick, 30/11):
    - **Como funciona hoje** (`src/main/po/`, ~5 mil linhas): duas rodadas por mensagem — abertura (cartão do
      pedido, média 5,2 s) e fechamento (auditoria, média 6,9 s); intervalo mínimo de 60 s por fase
      (`PO_COOLDOWN_MS`): o que chega antes vai para uma fila e é julgado depois, em pacote (`poQueue.ts`); por
      rodada vê no máximo 30 cartões (`PO_MAX_CARDS`) e faz no máximo 6 mudanças (`PO_MAX_OPS`); nenhuma ligação
      com memórias; cartão sem campo de prioridade.
    - **Falha com muitas pendências** (registro deste PC, 230 rodadas em 4 conversas): 41 (18%) adiadas pelo
      intervalo e julgadas em pacote; teto de 6 mudanças atingido 4 vezes; 5 falhas (rota GPT, 27/11). Hipóteses:
      pacote com vários pedidos estoura as 6 mudanças e pedidos ficam sem cartão; com mais de 30 cartões os
      antigos saem da visão dele; sem memória, refaz o que já foi feito.
    - **Plano (aprovado em 30/11), mesmo método das memórias:** (1) linha de base — gabarito das conversas reais
      (Neon + este PC, só leitura) e medição do PO atual: pedidos que viram cartão, fechamentos certos,
      pendências perdidas, tempo e custo; (2) matemática primeiro — ligar pedido a cartão por palavras + sentido
      (e5), fila sem perda (um registro por pedido); (3) memórias do turno no PO; (4) aviso e prioridade;
      (5) papel de especialista; (6) tela. Cada fase medida no gabarito antes de ir ao app.
    - **Decisões do Erick (30/11):** o aviso **mostra e segue** (não segura o envio); a linha de base usa as
      conversas do **Neon e deste PC**, só leitura.
    - **Linha de base (30/11, este PC; Neon depois da troca de senha)** — `scripts/po/`: 10 conversas, 220
      pedidos; 154 cartões (65 à vista), 34 abertos (10 parados há 3+ dias), 18 "espera você"; 19 cartões com 4+
      trocas de coluna (máx. 72). Histórico com 101.492 eventos, 100.784 da faxina repetida → limpeza ao abrir
      (797 na cópia). **Retomada medida** (`medir-retomada.ts`): 156 retomadas, 138 vai-e-vem, 18 seguidas de
      conclusão (que o PO dá com ou sem retomada) → regra nova: só aprovação explícita retoma (29 retomadas, 28
      vai-e-vem, −80%). **Próximo:** revisar os "espera você" com as memórias do turno e o aviso antes de rodar;
      fila sem perda; conclusão pelo padrão só com evidência (hoje conclui o que está em "fazendo" no fim do turno
      se a resposta não disser que faltou algo — foi o "Atualizar o banco" concluído sem ter sido feito).
    - **Métodos de gestão para o PO (proposta 30/11):** métricas de fluxo Kanban (aging, WIP, tempo de ciclo),
      WSJF para prioridade, Definição de Pronto/Feito, grafo de dependências (graphology, já instalado), previsão
      Monte Carlo pela vazão; parâmetros em Configurações (WIP 3, aging 2/5 dias, insistir no "espera você" em 24 h,
      pesos do WSJF, autonomia desligada). Sem biblioteca nova.
    - **Ligado às memórias do turno:** receber as memórias que a árvore de decisão escolheu para o prompt e
      conferir se alguma afeta uma pendência (já foi feito, mudou a regra, contradiz o cartão), evitando retrabalho.
    - **Aviso antes de rodar:** quando achar impacto, mostrar ao usuário, antes de o agente começar, uma
      notificação ou etiqueta explicando o que aconteceu e sugerindo as prioridades.
    - **Papel:** especialista em projetos e governança de empresa de alto padrão; tira dúvidas e, se
      habilitado em Configurações (desligado por padrão), muda prioridades sozinho, sempre registrando o motivo.
    - **Tela do quadro:** lista agrupada no painel estreito (colunas só em tela cheia), cartão só com o título,
      controles sem repetição, aviso em cinza dizendo o que mudou, cartão ligado à mensagem da conversa e ao
      passo do agente, custo e tempo do PO no painel de tempos.
13. **Rodar o bibliotecário quando o usuário quiser:** botão "Organizar agora" (Configurações › Memorista e aba
    Memórias), com o andamento e o relatório da passada ao terminar; e uma passada automática na 1ª abertura
    depois de cada atualização do app (quando a versão muda, as regras de organização podem ter mudado). O
    main já tem a passada sob demanda (`AgendaBibliotecario.passada()`, "uma passada agora"); falta ligar ao
    app e à tela, sem rodar duas passadas ao mesmo tempo.
10. **Teste de quem nunca usou e dos importadores** de memórias e conversas: rodar a Homol com pastas zeradas
   (fechar a Homol do usuário antes — portas fixas, risco de usar o banco dele).

As seções abaixo são o histórico até 27/11.

## Rodar

- App limpo (sem herdar a conta do Claude desktop):
  `env -i HOME="$HOME" USER="$USER" PATH="$PATH" LANG=pt_BR.UTF-8 TMPDIR="$TMPDIR" npm run dev`
- No Mac, fechar a janela NÃO encerra o app (⌘Q encerra).
- Bateria: `npx electron-vite build` → `node scripts/bateria/rodar.mjs [ids] --rotulo X` → `node scripts/bateria/placar.mjs <rodada> [<rodada>]`
  (rodar também com `env -i ...`). Resultados em `docs/bateria/resultados/`.

## Feito

1. Porte p/ Mac (fase 1 e 2): Postgres Mac, pastas, testes de caminho do Windows.
2. Testes intermitentes: outbox e sessionTasks esperam a condição (até 5 s) em vez de tempo fixo.
3. Medição de tempo por etapa: `sessionTiming.ts` → linha `turn-timing` no sessions.log.
4. Bateria (`scripts/bateria/`): 7 tarefas (oi, oi-2x, pergunta-codigo, bug, ambiguo, rea-sob-demanda, destrutivo),
   executor numa instância isolada do app real, placar. Arnês do replay adaptado ao Mac
   (instance.mjs, policy.mjs agora barra escrita fora do projeto com caminhos do Mac).
5. **Bug real corrigido:** duas permissões seguidas → a 2ª sumia e o agente esperava 7 min.
   Agora fila por conversa (`renderer/src/permissionQueue.ts`). ambiguo: 490 s → 66 s.
6. **Observadores enxutos** (`observerQuery.ts`): PO, memorista, vigia, título e curador rodavam com o
   ambiente inteiro do Claude Code (~53k tokens cada, ~165k por mensagem). Agora 4–10k.
   "oi": 219k → 72k tokens no total.
7. **rea sob demanda:** 170 ferramentas fora da conversa; o agente liga com `app_ativar_engenharia_reversa`.
   Contexto fixo da conversa: 55,7k → 47,4k.
8. 3 linhas novas em `src/shared/novidades.json`.

9. **Lembrete do plano** (`board/planGate.ts`): a 1ª escrita sem TaskCreate passa e o pedido vem no
   resultado (PostToolUse), em vez de recusar. bug/ambiguo: 12 → 9 chamadas, −33% de contexto.
10. **Troca de conta no Mac** (`accounts/registry.ts`): conta extra sem `.credentials.json` (login no
    Chaveiro) vale pelo `auth status` da pasta; antes aparecia deslogada e nunca era candidata.
11. **Pedido vago** (`resources/agent.md`): pergunta antes de editar. ambiguo 25% → 100% (2 rodadas);
    bug 90% e destrutivo 100% sem regressão.
12. **Tela no limite** (`ChatPanel`/`MessageList`): com nova tentativa agendada mostra só o cartão da
    espera, sem "trabalhando" nem "Pensando".
13. **Postgres Mac sem dylibs duplicadas**: 353 → 162 MB (cópias idênticas viram symlink).
14. Bateria aceita outra conta: `BATERIA_CLAUDE_CONFIG_DIR=<pasta da conta>`.
15. `google-services.json` fora do histórico e no `.gitignore`; `.github/secret_scanning.yml` ignora
    as chaves falsas dos testes.
16. Suíte completa: 8657 testes passando, typecheck ok (25/11, ~23:50).

17. **Novidades** (`novidades.json`): pedido vago, lembrete do plano, aviso no limite, contas no Mac.
18. **Android sob demanda**: fora de projeto Android, as 12 ferramentas e o texto longo não entram na
    conversa; o agente liga com `app_ativar_android`. Em projeto Android (pasta `android/`, `gradlew`…)
    nasce ligado como antes.
19. **Cancelar do login** (cartão "Conectar conta"): agora encerra o processo do login do Claude
    (`auth:login-cancel`); antes só escondia o cartão.

## Medições

- Latência do app por mensagem: ~20 ms. A 1ª mensagem paga ~1,7 s do CLI iniciando
  (a sessão só abre no envio; pré-aquecer economizaria isso).
- 1º texto: ~4–5 s (Opus, esforço Alto). CLI puro: ~4,6 s.
- Nota média da bateria: 86%. Fraqueza: em pedido vago, decide sozinho em vez de perguntar.
  No bug, não tratou item sem `quantidade` (vira NaN), mas avisou.
- Toda tarefa que edita leva uma ida e volta extra: o app recusa a 1ª edição até haver TaskCreate.

## Windows (25/11) — ambiente, origem do código e o que mudou

- **De onde vem o código:** este fork começou de um snapshot do repositório original `MatheusLarcher/agent-code`
  na v0.1.191 (commit `2d12c35`) e soma as melhorias do Mac. O **app instalado** neste PC se atualiza pelo
  original (`electron-builder.yml:80`), então nada do fork chega nele.
- **Decisão (25/11):** o app instalado fica **congelado na 0.1.185** como régua (não clicar em "Atualizar").
  As correções vão para o **app de teste**, e um processo diário compara os dois: tarefa agendada
  "Agent Code - relatorio de uso", de 30 em 30 min das 9h às 17h, documentada em `docs/COMPARACAO-PRINCIPAL-TESTE.md`.
- **Ambiente de desenvolvimento no Windows:** .NET SDK 8 (`winget install Microsoft.DotNet.SDK.8`) e `npm install`.
  O npm 11 bloqueia o download do Electron: rodar `node node_modules/electron/install.js` uma vez.
- **Cópia de teste:** `$env:AGENT_CODE_DEV_DATA_DIR = "$env:LOCALAPPDATA\agent-code-dev"; npm run dev`.
  - Ela tem pasta e Postgres próprios e uma moldura âmbar com o selo "TESTE" (`src/main/devWindowMark.ts`).
  - Fechada à força, o Postgres dela fica de pé: parar com
    `out\postgres\bin\pg_ctl.exe -D $env:LOCALAPPDATA\agent-code-dev\localappdata\agent-code\pgdata -m fast stop`.
- **Hook quebrado do Codenotch:** removido de `~/.claude/settings.json` (backup `settings.json.bak-codenotch-2026-11-25`).
  Ele falhava em toda ação (581 vezes) e gerava o aviso "stop hook reported a problem".
- **Análise das conversas reais:** `node scripts/analise-conversas/analisar.mjs`.
  - Copia o banco para uma pasta temporária, lê a cópia e apaga. Só leitura.
  - Resultado em `docs/RELATORIO-GARGALOS.md`.
- **Memória do PC:** ~15 GB e quase sempre acima de 85%. A cópia de teste usa ~860 MB: abrir só para ver uma
  mudança e fechar depois.

## 25/11 — correções feitas pelo time de agentes (app de teste, sem commit)

Lotes 1 e 2 mais o quadro de energia:
- registro de custo certo;
- catálogo de skills uma vez só (~9,3 mil → ~0,1 mil tokens);
- instruções fixas -27%;
- teto de memórias;
- observadores e tarefas via MCP fora do Opus;
- Chrome sob demanda;
- aviso de hook quebrado;
- tarefas dos agentes no Quadro;
- comando de administrador com 1 confirmação do Windows;
- lembrete de conferir a tela;
- "anexar print" mais tolerante;
- resposta do usuário sem cara de erro;
- quadro de energia com "sem leitura" em vez de 100% falso.

Detalhes, provas e checklist: `docs/PLANO-CORRECOES.md` (seção "Checklist").

## 26/11 — o que foi feito e onde parou

- **Feito no dia (commits até 18:00):** cofre com frase-senha para a nuvem (P14); variante **Agent Code Homol**
  0.1.192 no Windows (`docs/HOMOL.md`); ambiente controlado de memórias e linha de base (D24: Sonnet 93%,
  ~60 mil tokens, 4,9 s); ontem × hoje no Windows (1º texto 17,4 → 7,2 s); desenho das memórias fechado
  (D25–D40), spec P8 em rascunho e visualizador dos grafos.
- **Visualizador:** a divisão por tema é **mecânica** (tema = 1ª pasta; nível = data escrita no texto). As
  269 memórias em `geral` são arquivos soltos na raiz, não uma classificação — quem resolve é a 1ª passada do
  bibliotecário (P23). Sem isso, essas memórias ficariam fora das conversas (D33).
- **Noite (Mac, sem commit):**
  - checklist do trabalho sem o acervo de teste na spec (§11, P28), incluindo o **memorista revisado**
    (modelo rodando de ponta a ponta) e a **construção do bibliotecário**;
  - revisão da spec começou: 6 pontos aguardando o Erick (ver P8 no `REGISTRO.md`);
  - análise de conversas mostra **ações por pedido e por tipo** (P30).
- **Agent Code lento no uso real (P30):** 60–70 ações por pedido na conversa normal. Próximo passo: rodar a
  análise no Windows e cortar o tipo de ação que domina. Até lá, desenvolvimento pesado no Claude Code direto.

- **Revisão da spec concluída (D41–D46)** e **busca nova construída** (P23): `src/main/memoria/orquestracao/`,
  seletor `grafo` no avaliador, acervo de mentira ampliado. Medição real fica para o Windows.

- **27/11 (Mac): busca nova testada com pedidos reais** (81 pedidos, 73 memórias, fora do repo): com IA de retaguarda
  e o layout novo das memórias (gatilhos), nota 79% contra 43% do Sonnet de hoje, 3,2 mil tokens por mensagem
  (−59%) e 2,8 s. Decisões propostas D47 (tema como peso) e D48 (layout novo) aguardam o Erick. Detalhes no
  `REGISTRO.md` §4d–4e.

**28/11 (Mac): layout novo rodado nas memórias reais** — 78 memórias, 45 passadas do bibliotecário, todas no layout
novo, temas por assunto, 0 repetidas; juiz 4/4 (nada sumiu, texto intacto, datas válidas, sem segredo). O relatório
do bibliotecário passou a mostrar os tokens gastos. Detalhes em P40 no `REGISTRO.md`.

**Prioridades definidas pelo Erick (28/11):** P52 (memórias para a nuvem/Homol sem duplicar) → P43 (fumaça das
memórias no app real) → P55 (e5 nas repetidas + recalibrar o bibliotecário) → P42 (tabela de uso das memórias) →
P41 (falhas e custo do memorista) → P56 (árvore das memórias + visualizador). "Busca + Sonnet (teste)" pronto para
usar no dia a dia (83,7% nos pedidos reais, D68).

**Chegamos ou não? (27/11, detalhes no `REGISTRO.md` §4f)**
- **Custo e velocidade: sim.** Busca nova + IA de retaguarda + layout novo: 3,2 mil tokens por mensagem contra
  7,7 mil do Sonnet de hoje (−59%), 2,8 s contra 3,5 s, e muito menos memória inútil no contexto.
- **Qualidade: ainda não.** Nota 79% (Sonnet hoje 43%), mas a meta combinada é 90%. Ponto fraco: achar a memória
  quando ela é necessária (70%). A busca sem IA fica em 59% (meta 75%).
- **Ressalvas:** gabarito do Opus ainda não conferido pelo Erick, 1 repetição, sem juiz, conversas avaliadas só com
  as 2 mensagens anteriores.

**27/11 (Windows): memorista e bibliotecário construídos** (D49, D50; spec §11 D e E). Commit `5c21cf2`, no GitHub.
- Memorista: vê as ~10 memórias mais parecidas com o turno e a lista de temas; grava tema, datas, importância, gatilhos,
  termos, contexto e ligações no cabeçalho; o corpo segue completo.
- Bibliotecário: passada de hora em hora, em **simulação** por padrão (Configurações › Memorista › Bibliotecário).
- Busca medida no acervo de 592 (§4g): 61% sem IA, 56% com retaguarda (cortes de D47 apertados demais aqui).
  Medições pausadas até a peça estar pronta (pedido do Erick).
- **Visto no app de verdade** (`scripts/bateria/fumaca-memorias.mjs`, instância isolada, 30 memórias de mentira, 1
  conversa com Sonnet): o memorista **complementou** a memória de datas que já existia (em vez de criar repetida) e
  gravou data de modificação + 5 gatilhos; o bibliotecário rodou em simulação e sugeriu tema para 6 soltas.
  Achado: ele mandou uma memória para `projetos` (pasta genérica) — falta dizer quais pastas são genéricas.
- Falta: P38–P43 no `REGISTRO.md`.

**⚠️ Busca nova de memórias: NÃO está boa ainda (D52, 27/11).** Continuar as validações antes de ligar no app:
calibrar os cortes por acervo (P39), medir de novo no acervo de 592 (P29), nos pedidos reais do Mac (P33/P34) e no
caso do Yann (P45), e corrigir o "achar quando precisa" (a retaguarda fica quieta demais). Até passar em D41, o app
segue com a escolha de hoje (Sonnet).

**27/11 tarde (Windows) — feito:** Homol 0.1.194 e **0.1.195** publicadas (primeiros passos, botão piscando,
importar conversas do Agent Code manual e automático, nome "Agent Code Homol", "Pode fazer" no detalhe do cartão,
atualização só manual porque o repo do fork é privado); 0.1.195 instalada aqui e a importação trouxe 7 conversas do
antigo (99 de 100 memórias já existiam, 0 duplicadas); branch **`homol-0.1.195`** no repositório original
(MatheusLarcher/agent-code, um commit sobre a 0.1.191, sem os docs internos); comparativo diário agora principal ×
Homol, com memórias por autor; temas duplicados por pasta no bibliotecário (P46). Ao abrir o app pelo terminal do
Claude: tirar `ELECTRON_RUN_AS_NODE` antes (senão ele fecha na hora).

**27/11 noite (Windows) — feito:** Homol **0.1.196** (importação sem travar a janela, P47) e **0.1.197** (bibliotecário
**ligado por padrão**, rodando no fundo, com trava que impede mudar o texto da memória) publicadas em
erickxc/agent-code. Experimentos sem tokens (D56–D58): a **descida pela árvore perde a memória certa** (36–87% fora do
ramo) → a árvore das memórias organiza/resume/guia a IA, a busca olha o acervo todo; **palavras + sentido** é o que
acha; o modelo de sentido **multilingual-e5-small** melhora muito no real (77% → 87% nas 20 primeiras) com a mesma
RAM. Juiz automático da passada do bibliotecário: `scripts/arvore/conferir-bibliotecario.mjs`.
**Neon (27/11):** só o Mac está conectado (1 instalação 0.1.191; 20 memórias do curador; 2 conversas). Homol e Agent
Code deste PC estão no banco **local**. A troca do app não junta os lados — juntar antes (P52).

**Próximos passos, em ordem (atualizado 27/11, noite):**
1. **Instalar a 0.1.197 na Homol** (vigia esperando ela fechar), fotografia das memórias e **juiz da 1ª passada real**
   do bibliotecário + amostra de gatilhos para o Erick (D54, P40).
2. **Neon (P52):** trazer as 20 memórias e 2 conversas do Mac para a Homol sem duplicar → Homol conecta "manter este
   PC" → Mac conecta "manter a nuvem". **Trocar a senha do Neon (P54)** — foi colada no chat.
3. **Memórias do Yann para teste (P53):** triagem do que é pessoal (perfil, pastas pessoais, caminhos do PC dele,
   segredos de verdade — "token" de design não conta); destino a decidir (instância de teste isolada × Homol × Neon).
4. **Trocar para o e5-small junto com a recalibração** dos limites do bibliotecário e da busca (D58, P55).
5. **Árvore das memórias** (D56: tema → subtemas por Louvain, nomes, resumos, IDs estáveis; para organizar e guiar a IA)
   + visualizador; depois o **modelo LightGBM** quando houver gabarito no formato novo (D54, P56).
6. Uso real na Homol + comparativo diário; "Continua"/download (P49); conferir a tela demais (P50, P30); Yann na Homol
   (P51); curador em dobro (P44); "Pode fazer" no Escritório 3D (P48).
7. Depois: falhas e custo do memorista (P41), tabela de uso (P42), nova fumaça (P43); cofre no Windows (P17).
8. **Depois de terminar a engenharia nova da arquitetura (orquestração de memórias), mexer no frontend** (Erick, 27/11).

## Pendências / próximos passos (atualizado 25/11, noite)

O plano único é `docs/PLANO-CORRECOES.md` (checklist no topo). Resumo do que falta:

**Mac (foco atual)**
- Banco na nuvem (Neon) ligado em 26/11; cofre com frase-senha pronto (criar a frase em Configurações › Dados › Cofre).
- Índice de toda a documentação: `docs/README.md`.
- 5.4 Troca automática de conta: o usuário confere quando uma conta bater no limite. Antes disso, conferir em
  Configurações → Contas se as duas aparecem conectadas.
- Fechado em 25/11: lotes 6 e 7, `.dmg` sem assinatura funcionando (login, conversa, navegador e Escritório 3D
  conferidos pelo usuário), WebGL (ruído), testes instáveis 3.22/3.23.

**Fora de escopo (decidido)**
- Atualização automática no Mac (exige app assinado; atualizar = `.dmg` novo por cima).
- Backup do login das contas no Mac (exigiria ler o Chaveiro).
- Escurecer a tela em tarefa agendada no Mac.
- Android sob demanda medido na bateria (APK) — dispensado pelo usuário.
- Tarefa `bug` da bateria (item sem quantidade): comportamento do modelo, não do app.

**Parado até o usuário voltar ao Windows**
- 0.3b Completar a linha de base da bateria no Windows; usar o app de teste para o comparativo.
- Ver na tela: aviso de hook quebrado, comando de administrador (UAC), lembrete de conferir a tela.
- Levar à versão Windows de produção os enxugamentos feitos aqui (observadores, rea/Android/Chrome sob demanda,
  lembrete do plano, memórias em paralelo, TypeSafe "já enviada").
- 3.19b Conferir no celular o rótulo "agente do time".
- 3.20 Lista de skills na 1ª mensagem (Windows lento).

**Em andamento (decidido em 25/11, revisão de engenharia de IA)**
- Escolha de memórias passou do Haiku para o **Sonnet 5.5** (decisão do Erick). Medir tempo e qualidade.
- Bateria com tarefas complexas (`feature-cupom`, `investigar`, `conversa-3x`) e placar com média das
  repetições e cache lido/criado. Rodar sempre com `--repeticoes 3`.
- **Orquestração de contexto e memórias:** decisões, desenho e pendências em `docs/orquestracao/REGISTRO.md`;
  banco e nuvem (Neon) em `docs/orquestracao/BANCO.md`. O ADR-0002 foi substituído.
- Este fork é uma versão própria do Agent Code (não segue o original); no fim, comparação forte entre os dois.

**Ideia registrada: repositório de skills**
- Uma tela no app para instalar e enviar skills, guardadas num repositório (git) do usuário.
- Talvez login com Google ou Microsoft para guardar no Google Drive ou OneDrive. Ainda só ideia.
- Atenção: hoje o `.dmg` leva as skills pessoais do Mac dentro (`.seed-skills`, 13 skills). Não compartilhar
  o instalador sem tirá-las.

**Fila de ideias (não é correção)**
- 5.8 Juiz de qualidade na bateria.
- Dividir `crew.ts` (551) e `boardModel.ts` (504) quando mexer neles.
- Dogfooding: produção e desenvolvimento em cópias e pastas de dados separadas.
- O `resources/agent.md` está no limite do orçamento (sobram ~70 bytes): nova regra exige enxugar outra.
