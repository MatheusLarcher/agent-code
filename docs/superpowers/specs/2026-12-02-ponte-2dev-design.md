# Ponte 2Dev ↔ Agent Code — desenho

Data: 02/12/2026 · Repositórios: `agent-code` (branch `yann`) e `2D-Code` (o app 2Dev)

## 1. Objetivo

Dois sentidos entre os apps que rodam na mesma máquina, com o mesmo usuário do Windows:

- **Ida (2Dev → Agent Code):** na ficha de um pedido do 2Dev, o botão "Enviar ao Agent Code"
  abre uma tarefa no Agent Code com o conteúdo do pedido. O agente trabalha na pasta escolhida e,
  ao terminar, registra a resposta no próprio pedido.
- **Volta (Agent Code → 2Dev):** em qualquer conversa do Agent Code, enquanto o 2Dev estiver
  aberto, o agente usa as ferramentas do 2Dev — pedidos e cofre — agindo como a pessoa logada
  no 2Dev daquela máquina.

Fora do escopo: o Agent Code logar sozinho no servidor do time; acesso entre máquinas diferentes;
eventos empurrados (SSE) — a ida usa o `agent_code_tarefa` por consulta, que já existe.

## 2. Decisões do usuário

| Tema | Decisão |
|---|---|
| Poderes do Agent Code no 2Dev | Pedidos completos; cofre: pedir acesso, ler senha e gestão de acesso |
| Botão | A pessoa escolhe a pasta (o 2Dev lembra a última por sistema); o agente responde o pedido |
| Confirmação de ação sensível | Cartão no chat do Agent Code |
| Caminho técnico | Ponte local no 2Dev (`/ponte`) com token privado em arquivo |

Decisão do agente aprovada junto com o desenho: `pedidos_criar` e `pedidos_responder` também
passam por cartão (botão normal); as destrutivas do cofre usam o botão de segurar, como no 2Dev.

## 3. Arquitetura

```
 2Dev (Electron)                                   Agent Code (Electron)
 ┌──────────────────────────────┐                  ┌───────────────────────────────┐
 │ FichaPedido  [Enviar ao AC]──┼── HTTP MCP ─────▶│ /mcp  (MCP de entrada, 47110+  │
 │   └ acompanha agent_code_tarefa                 │        ou 47150+ na Homol)    │
 │                              │                  │                               │
 │ MCP de entrada (47190+)      │                  │ Sessão do agente              │
 │   /mcp    (já existe)        │                  │   mcpServers.2dev = {type:http│
 │   /ponte  (NOVO) ◀───────────┼── HTTP MCP ──────┤     url, Authorization}       │
 │   /ponte/preparar|aprovar ◀──┼── HTTP JSON ─────┤   gate do 2dev no canUseTool  │
 │                              │                  │                               │
 │ ~/.2dev/ponte.json (porta, token)  ◀── lê ──────┤ ao abrir cada sessão          │
 └──────────────────────────────┘                  └───────────────────────────────┘
```

### 3.1 Descoberta e confiança (volta)

- O 2Dev grava `~/.2dev/ponte.json` = `{ versao: 1, porta, token, pid, iniciadoEm }`.
  - `token`: 32 bytes aleatórios em base64url, gerado a cada subida do 2Dev. Fica em claro no
    `ponte.json` porque o Agent Code precisa lê-lo; a proteção é a pasta ser do usuário do Windows
    (o mesmo limite de confiança do cofre local). Trocar a cada subida faz o arquivo antigo não
    valer para nada depois que o 2Dev fecha.
  - Regravado a cada subida do servidor MCP de entrada; apagado ao sair.
  - Gravação atômica (temporário + rename).
- `/ponte` só aceita `Authorization: Bearer <token>` com comparação em tempo constante
  (reaproveita `bearerMatches`), e mantém as checagens de `Host` e `Origin` do `/mcp`.
  O token público do Forgia **não** abre `/ponte`, e o token da ponte não abre `/mcp`.
- O Agent Code lê o arquivo ao montar `mcpServers` de cada sessão (`agentSession.ts:1140`):
  - arquivo ausente, ilegível, `versao` desconhecida ou `pid` morto → não registra o `2dev`;
  - presente → `mcpServers['2dev'] = { type: 'http', url: http://127.0.0.1:<porta>/ponte,
    headers: { Authorization: 'Bearer <token>' } }`.
  - Não vale para o Agent Manager (planejamento) nem para o memorista/observador.
- `'2dev'` entra em `RESERVED_MCP_SERVER_NAMES` (`mcpInbound/mcpConstants.ts:43`): tarefa do MCP
  de entrada não pode sobrescrevê-lo.

### 3.2 Ferramentas da ponte (no 2Dev)

O `/ponte` é um segundo `McpToolsApi` servido pelo mesmo `McpHttpServer`. As ferramentas são as
que o agente do 2Dev já tem, chamando os mesmos `criarPedidos`/cofre do time (mesma sessão com o
servidor, mesma máquina aprovada). Nomes iguais aos de hoje, para reaproveitar regras e textos:

| Grupo | Ferramentas | Classe |
|---|---|---|
| Pedidos | `pedidos_pessoas`, `pedidos_sistemas`, `pedidos_listar`, `pedidos_ver` | leitura |
| Pedidos | `pedidos_criar`, `pedidos_responder` | confirmar |
| Cofre (pessoa) | `cofre_time_listar`, `cofre_time_meus_pedidos` | leitura |
| Cofre (pessoa) | `cofre_time_ler` | leitura, **secreta** (ver 3.5) |
| Cofre (pessoa) | `cofre_time_pedir_acesso`, `cofre_time_cancelar_pedido` | as classes de hoje |
| Cofre (gestão) | todas as `cofre_gestao_*` de `cofreMcpGestao.ts` | as classes de hoje (`leitura`/`confirmar`/`segurar`) |

- A lógica das ferramentas sai do formato `createSdkMcpServer` (que só serve à sessão interna) para
  funções puras `{ nome, descricao, shape, classe, preparar?, executar }`, usadas pelos dois
  caminhos: o MCP interno do agente do 2Dev e a ponte. Sem duplicar regra.
- Gestão continua negada fora da máquina master (`SO_MASTER`), como hoje.
- `tools/list` da ponte lista só o que faz sentido para quem está logado (gestão some fora da master).
- 2Dev sem login → toda chamada responde erro legível "Entre no 2Dev para usar as ferramentas do time."

### 3.3 Confirmação (cartão no Agent Code, trava no 2Dev)

Fluxo para uma ferramenta de classe `confirmar`/`segurar`:

1. O agente do Agent Code chama `mcp__2dev__<ferramenta>`.
2. O gate do Agent Code (`canUseTool`, `agentSession.ts:1649`, e o `PreToolUse` com `ask`, como o
   gate destrutivo de `agentSession.ts:1593`) reconhece o prefixo `mcp__2dev__` e faz
   `POST /ponte/preparar { ferramenta, entrada, conversa }`.
3. O 2Dev roda o mesmo `decidirPermissaoCofre` (e o equivalente novo para pedidos): valida, resolve
   o alvo, guarda o pendente e devolve `{ tipo: 'permitir' }`, `{ tipo: 'negar', mensagem }` ou
   `{ tipo: 'perguntar', classe, chave, exibir }`.
4. `perguntar` → o Agent Code mostra o cartão com o `exibir` (botão normal ou de segurar). Vale
   **mesmo com "Permitir tudo"** e em handoff `tudo_exceto_destrutivo`.
5. Confirmou → `POST /ponte/aprovar { chave }` e libera a chamada; recusou →
   `POST /ponte/descartar { chave }` e nega com "O usuário recusou.".
6. A ferramenta executa no 2Dev só se o pendente daquela chave (conversa + ferramenta + entrada
   canônica) estiver aprovado; usa uma vez. Sem aprovação → `SEM_CARTAO`; alvo mudou → `ALVO_MUDOU`.

Leitura (`permitir`) passa sem cartão. Falha de rede no `preparar` → nega com "Não consegui falar
com o 2Dev agora; ele está aberto?".

O Agent Code ganha a `BotaoSegurar` e o trecho de `PermissionModal` que lê `__confirmacao`
(portados de `2D-Code/src/renderer/src/ui/`).

### 3.4 Botão "Enviar ao Agent Code" (ida)

Na `FichaPedido` do 2Dev, para quem recebeu o pedido:

1. **Achar o Agent Code:** `GET /agent-code` em 47110–47149 e 47150–47189 (o mesmo que o Forgia
   faz), com o token público. Nenhum → botão desabilitado com a dica "Abra o Agent Code nesta
   máquina". Dois (normal e Homol) → a caixa deixa escolher; lembra a última escolha.
   Com `pronto: false` → mostra o `motivo` (ex.: login).
2. **Caixa de envio:** pasta do projeto (preenchida com a última usada para o `sistema` do pedido,
   guardada em `preferencias.ts`; botão "Escolher pasta"), modelo opcional (lista `modelos` do
   `GET /agent-code`), e "Enviar".
3. **Envio:** `agent_code_enviar` com
   - `cliente: "2Dev"`, `projeto: <pasta>`, `imagens`: anexos de imagem do pedido (até o limite do
     MCP de entrada; os demais anexos entram como lista de nomes no texto);
   - `prompt`: número, assunto, texto, quem pediu, sistema, urgência, e o final fixo:
     "Quando terminar, registre a resposta no pedido Nº <n> com a ferramenta
     `mcp__2dev__pedidos_responder`. Se faltar informação, pergunte."
4. **Acompanhamento:** o 2Dev guarda `{ pedido, tarefa_id, conversa_id, porta }` localmente e
   consulta `agent_code_tarefa` a cada 5 s enquanto a ficha ou a lista está aberta (30 s fora dela).
   A ficha mostra "Com o Agent Code: rodando / esperando sua resposta lá / concluído / erro /
   cancelado". Com `status: pergunta`, só avisa "O Agent Code tem uma pergunta" (a resposta é dada
   no Agent Code). Botão "Cancelar" chama `agent_code_cancelar`.
5. Reiniciar o Agent Code perde as tarefas dele: `Tarefa não encontrada` → a ficha mostra
   "O Agent Code foi reiniciado; envie de novo se precisar."

### 3.5 Senha fora do histórico do Agent Code

Portar do 2Dev `src/shared/secretTools.ts` (`SECRET_TOOL` já casa com `mcp__2dev__cofre_time_ler`)
e o uso em:
- `persistence/writeQueue/conversationPrepare.ts` (esconde o resultado antes de gravar);
- `components/chatSubagentModel.ts` (não mostra na tela de subagente).
O Agent Code hoje só trata `memory_secret_get` nos pontos de tela; passa a usar a regra única.

## 4. Onde mexe

**2D-Code (2Dev)**
- `src/main/mcpInbound/` — rota `/ponte`, `/ponte/preparar|aprovar|descartar`, `ponteArquivo.ts`
  (grava/apaga `ponte.json`), token da ponte.
- `src/main/time/` — extrair as definições de pedidos e cofre para funções puras; gate de pedidos
  (`confirmar` para criar/responder) no mesmo formato do cofre.
- `src/main/agenteCode/` (novo) — descoberta, `agent_code_enviar/tarefa/cancelar` como cliente,
  registro local das tarefas por pedido.
- `src/renderer/src/pedidos/` — botão, caixa de envio, faixa de andamento na `FichaPedido`.
- `src/shared/novidades.json` — uma linha em `"proxima"`.

**agent-code**
- `src/main/ponte2dev/` (novo) — leitura do `ponte.json`, config do servidor `2dev`, cliente do
  `preparar/aprovar/descartar`.
- `src/main/agentSession.ts` — registrar o `2dev` em `mcpServers`; gate no `canUseTool` e `ask` no
  `PreToolUse` para `mcp__2dev__*` sensíveis.
- `src/main/mcpInbound/mcpConstants.ts` — `'2dev'` reservado.
- `src/shared/secretTools.ts` + persistência + `chatSubagentModel.ts` — senha escondida.
- `src/renderer/src/ui/BotaoSegurar.tsx`, `PermissionModal.tsx` — cartão com `__confirmacao`.

Arquivos novos abaixo de 500 linhas; validação com zod em toda borda (`/ponte`, `ponte.json`,
respostas do Agent Code no 2Dev).

## 5. Erros

| Situação | Comportamento |
|---|---|
| 2Dev fechado ao abrir a sessão | Sem servidor `2dev`; o agente diz que precisa do 2Dev aberto |
| 2Dev fechado no meio da sessão | Chamada falha com erro legível; nada é feito |
| 2Dev reaberto (porta e token novos) | Chamadas da sessão antiga falham (401); a próxima sessão relê o `ponte.json` |
| Token errado / `Origin` presente / `Host` estranho | 401/403, sem detalhe |
| 2Dev sem login ou máquina não aprovada | Erro legível pedindo para entrar no 2Dev |
| Gestão fora da master | `SO_MASTER`, como hoje |
| Executar sem cartão aprovado | `SEM_CARTAO`; nada é feito |
| Agent Code ausente ao clicar | Botão desabilitado com a dica |
| Agent Code reiniciado com tarefa em andamento | Ficha avisa e oferece reenviar |

## 6. Testes

**2Dev (vitest)**
- `/ponte`: token certo/errado, token do Forgia recusado, `Origin` recusado, `tools/list` sem gestão
  fora da master.
- `preparar → aprovar → executar` uma vez; executar sem aprovar → `SEM_CARTAO`; entrada mudada →
  outra chave.
- `ponte.json`: gravado na subida, regravado com porta nova, apagado ao sair, gravação atômica.
- Botão: descoberta com 0/1/2 Agent Codes (servidor falso), montagem do prompt, acompanhamento
  dos status, "Tarefa não encontrada".
- As ferramentas internas do agente do 2Dev seguem passando nos testes atuais depois da extração.

**Agent Code (vitest)**
- Leitura do `ponte.json`: ausente, inválido, `pid` morto, válido → config http com header.
- `2dev` reservado no `agent_code_enviar`.
- Gate: leitura passa; `confirmar` mostra cartão mesmo com "Permitir tudo"; recusa descarta;
  falha de rede nega.
- `secretTools`: resultado de `mcp__2dev__cofre_time_ler` escondido ao gravar e na tela de subagente.

**Ponta a ponta (instâncias de teste)**
- 2Dev de teste e Agent Code com moldura TESTE abertos; enviar um pedido do servidor de teste, ver a
  conversa abrir no Agent Code, o cartão de `pedidos_responder` aparecer e a resposta chegar ao
  pedido. Prints da ficha e do cartão.

## 7. Ordem de entrega

1. 2Dev: extrair as ferramentas para funções puras (sem mudar comportamento).
2. 2Dev: `/ponte` + `ponte.json` + `preparar/aprovar/descartar`.
3. Agent Code: leitura do `ponte.json`, servidor `2dev`, gate com cartão, `secretTools`.
4. 2Dev: botão "Enviar ao Agent Code" e acompanhamento.
5. Ponta a ponta com as duas instâncias de teste.
