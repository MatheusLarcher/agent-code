# Relatório de gargalos de uso — 25/11/2026

**De onde vêm os dados:** cópia do banco do app tirada em 25/11/2026 às 09:37. Só leitura, nada saiu do PC.
O banco deste PC começou do zero em 19/11, então a base é pequena: **4 conversas, 56 pedidos e 61 milhões
de tokens lidos**. A ela se somam as 166 sessões dos observadores (memorista, vigia, título), que rodam em
segundo plano. Os números servem para ordenar o que melhorar, não como estatística fina.

**Como rodar de novo:** `node scripts/analise-conversas/analisar.mjs`. O resultado completo fica em
`%LOCALAPPDATA%\agent-code\analise-conversas\`, fora do repositório, porque tem trechos das conversas.

## Situação em 25/11, com o código mais recente

O repositório (`erickxc/agent-code`) está igual ao GitHub. Ele é a versão 0.1.191 do repositório original
mais as melhorias feitas no Mac. **O app instalado neste PC é a 0.1.185** e se atualiza pelo repositório
original, então nenhuma correção do fork chegou nele. Os números abaixo valem para o app instalado.

| # | Gargalo | Situação no código atual | Onde está o conserto |
|---|---|---|---|
| 1 | Hook quebrado | ✅ Resolvido nesta máquina, e o app de teste avisa sozinho (lote 2) | Plano 3.2 |
| 2 | Contexto fixo pesado | ✅ No fork (lote 2): catálogo de skills ~9,3 mil → ~0,1 mil tokens, instruções -27%, memórias com teto, Chrome só quando ligado. Medir no comparativo | Plano 2.1 |
| 3 | Observadores caros | ✅ No fork: enxugados, e o memorista não herda mais o Opus (lote 1) | Plano 2.2 |
| 4 | Trava "declare o plano" | ✅ Corrigido no fork (lembrete). Falta chegar ao app instalado | Plano 3.1 e 0.2 |
| 5 | Terminal colado à mão | ✅ No fork (lote 2): o agente roda o comando como administrador sozinho, com 1 confirmação do Windows | Plano 4.1 |
| 6 | Telas reprovadas | 🟡 No fork (lote 2): lembrete de conferir a tela. Medir no comparativo (retrabalho) | Plano 4.2 |
| 7 | Registro de custo errado | ✅ No fork (lote 1): cada chamada com o próprio uso e uma linha por resposta | Plano 1.1 e 1.1b |
| 8 | Tropeços pequenos | ✅ No fork (lote 1): anexar print, resposta como erro e Chrome desligado | Plano 3.3 a 3.5 |

Plano completo: `docs/PLANO-CORRECOES.md`.

---

## 1. Um hook quebrado roda em toda ação e enche o chat de avisos
- **O que acontece:** nas configurações do Claude há um hook que chama `Codenotch\codenotch-hook.exe`,
  programa que não existe mais. Ele falha antes e depois de cada comando, leitura, edição e mensagem.
- **Quantas vezes:** 581 falhas. No chat, o aviso "stop hook reported a problem" apareceu 45 vezes e
  "A hook gave no usable answer" 6 vezes.
- **Exemplo:** `/usr/bin/bash: ... codenotch-hook.exe: No such file or directory`, a cada passo do agente.
- **Melhoria no app:** detectar hook que aponta para um programa inexistente e avisar **uma vez**, com o
  botão "Desligar este hook". Repetir o aviso a cada turno só gera ruído.
  *(Dá para resolver hoje tirando o Codenotch de `~/.claude/settings.json`. Não mexi nisso.)*

## 2. Cada conversa já começa pesada, e pedidos com imagem ficam caros
- **O que acontece:** antes de você digitar qualquer coisa, a 1ª chamada já leva **73 a 82 mil tokens**
  de contexto fixo (instruções, catálogo de skills, memórias, ferramentas). Esse peso é lido de novo a cada
  passo do agente, e o contexto chegou a 406 mil tokens.
- **Quantas vezes:** em média 1,1 milhão de tokens por pedido. O pedido mais caro gastou 5,7 milhões de
  tokens em 39 chamadas e levou 4 minutos.
- **Exemplo:** "[imagem] quero que verifique por que a página do KB continua assim" → 39 chamadas, 5,7 M tokens.
- **Melhoria no app:**
  - enxugar o contexto fixo no Windows (no Mac já caiu para cerca de 47 mil; o catálogo de skills chega a vir duas vezes);
  - mostrar o tamanho do contexto na tela;
  - sugerir uma conversa nova quando o contexto passar de cerca de 200 mil.

## 3. Os observadores em segundo plano gastam mais da metade do que as conversas gastam
- **O que acontece:** memorista, vigia e título abrem uma sessão própria a cada turno.
- **Quantas vezes:** 166 sessões (139 só em 24/11), com 33 milhões de tokens. Isso equivale a 54% do que as
  4 conversas gastaram. 251 das respostas foram do Opus, o modelo mais caro.
- **Exemplo:** 24/11, dia de duas conversas, teve 139 sessões do memorista.
- **Melhoria no app:**
  - observador sempre num modelo leve;
  - juntar vários turnos numa só leitura;
  - teto diário de uso;
  - mostrar o consumo dos observadores separado no painel de uso.

## 4. A trava "declare o plano" recusa a primeira escrita
- **O que acontece:** a 1ª vez que o agente tenta gravar um arquivo, o app recusa até ele criar as tarefas
  do quadro. Cada recusa é uma ida e volta perdida.
- **Quantas vezes:** 5 das 19 gravações de arquivo foram recusadas (26%).
- **Exemplo:** "Antes de escrever no projeto, declare o plano: chame TaskCreate…" (aconteceu nesta conversa também).
- **Melhoria no app:** trazer para o Windows o "lembrete do plano" que já existe no fork do Mac: a escrita
  passa e o lembrete vem junto, sem recusar.

## 5. Você vira o mensageiro do terminal
- **O que acontece:** quando o comando precisa de administrador, o agente pede que você rode o comando e
  cole a saída no chat.
- **Quantas vezes:** 4 saídas de PowerShell coladas na conversa do diagnóstico do PC, seguidas de
  "você mesmo não consegue fazer este diagnóstico completo no computador?".
- **Exemplo:** "PS C:\WINDOWS\system32> powershell -ExecutionPolicy Bypass -File …".
- **Melhoria no app:** um jeito de rodar um comando como administrador com **uma** confirmação do Windows,
  e a saída indo direto para o agente, sem copiar e colar.

## 6. Retrabalho: telas reprovadas e pergunta sem resposta
- **O que acontece:** o resultado visual sai errado e você precisa reclamar, ou faz uma pergunta direta e
  recebe um texto que não responde.
- **Quantas vezes:** 8 dos 56 pedidos (14%) têm correção ou reclamação explícita. 5 deles são sobre a tela,
  todos na conversa do KB.
- **Exemplos:** "não gostei dessa barra preta grossa ao redor. mude isso urgentemente" ·
  "não entendi, vc não me respondeu".
- **Melhoria no app:**
  - em mudança visual, o agente tira print e confere antes de dizer que terminou;
  - quando a mensagem é uma pergunta, a resposta começa por ela, em uma frase.

## 7. O registro de custo do app está errado
- **O que acontece:**
  - a tabela de chamadas grava o total acumulado do turno em cada linha, como se fosse de cada chamada;
  - o custo em dólar fica sempre vazio.
- **Quantas vezes:** em 88 grupos de linhas o mesmo número se repete. Uma linha mostra 30 milhões de tokens
  "numa chamada", mais que a janela inteira do modelo.
- **Exemplo:** a conversa do KB soma 2,9 bilhões de tokens nessa tabela. O valor real foi 31 milhões.
- **Melhoria no app:** gravar o uso de cada resposta sem repetir. Sem isso, qualquer tela de custo baseada
  nessa tabela mostra números inflados, e não dá para medir os itens 2 e 3 dentro do app.

## 8. Pequenos tropeços de ferramenta
- **"Anexar print" recusado:** 2 de 7 vezes, porque o nome do cartão não bateu, mesmo havendo um só
  cartão na conversa. Melhoria: com um cartão só, usar esse; com vários, aceitar o mais parecido.
- **Sua resposta a uma pergunta do agente aparece como erro:** 2 de 2 vezes, a resposta voltou marcada como
  falha. Melhoria: marcar como resposta normal.
- **Controle do Chrome desligado:** 1 vez o agente tentou usar sem a permissão ligada. Melhoria: não
  oferecer a ferramenta enquanto ela estiver desligada.

---

**O que NÃO é gargalo hoje:**
- **Contexto resumido no meio da conversa:** 0 vezes (o maior contexto foi 406 mil).
- **Falha que se repete em sequência:** 0. Os 7 erros de comando (exit code ≠ 0, em 151 comandos) foram casos isolados.
- **Pedidos de permissão à toa:** quase nenhum. Houve 2 perguntas do agente e poucas confirmações em texto,
  como "Faça isso", "Autorizo" e "sim, sobe pro git".

**Limites:**
- Retrabalho e confirmação são detectados por palavras-chave. Conferi os casos um a um e tirei 2 falsos
  positivos da contagem.
- Os tempos só existem para os turnos que o app mediu: 0,7 h no total.

**Por onde eu começaria:** 1 (é de graça), 4 (já existe pronto no Mac) e 3 + 2 (é onde está o maior gasto).
