# Skillado — quem escolhe as skills de cada mensagem

Entregue em 01/12/2026. Código em `src/main/skillado/`, painel em `src/renderer/src/components/PainelSkillado.tsx`,
medições em `scripts/skillado/`.

## Versão 3 (02/12) — cascata: a conta antes do modelo

Pedido do usuário: o Skillado é chamado por matemática, como as memórias; o modelo só na dúvida. É a cascata
recomendada no estudo (docs/SKILLADO-ESTUDO.md, "Modelo recomendado"), no equilíbrio que o usuário escolheu
("equilibrado": modelo em ~metade das mensagens; no estudo, 24/83 acertos contra 29/83 do modelo sempre, falando
à toa em 16% contra 18%, com metade do custo).

1. **Citada no pedido** (`citada`, a mesma regra da trava): a skill vai, e o manual junto, **sem o modelo**.
2. **Calado:** `historico.consultar` devolve `topo`, a maior semelhança (e5) do pedido com um pedido antigo que
   usou skill. Abaixo da **mediana** dos `topo` dos pedidos recentes (janela de 200, na memória do processo),
   nenhuma skill, **sem o modelo**. Pedido que não parece com nenhum que usou skill quase nunca precisa de uma.
   Com menos de 20 pedidos medidos desde que o app abriu não há corte: tudo vai ao modelo.
3. **O meio** vai ao modelo, como antes (catálogo + regras + conversa + arquivos + dica do histórico).

O registro de decisões grava `caminho` (`conta`/`modelo`), `topo` e `corte` em cada `skill.escolha`, e o
`modelo` do evento vira `conta` quando o modelo não foi chamado. O painel mostra a etapa "Decidido sem o modelo".
**A conferir no uso:** a parcela que vai ao modelo (meta ~50%), se o "calado" cala pedidos que usaram skill
(`rotulo.skill-usada` depois de um `caminho: conta` sem indicação) e o custo por mensagem (`tokensDetalhe`).
Regras do usuário **não** decidem sozinhas (no estudo, só 22,9% em 1º; "tela" aparece em pedidos sem tela).

## Versão 2 (01/12, tarde) — depois do estudo (docs/SKILLADO-ESTUDO.md)

- **Histórico como dica ao modelo** (`historico.ts`): as skills que os pedidos mais parecidos do usuário usaram
  (conversas do Claude Code + registro do Skillado) entram no prompt como dica — "pedidos parecidos seus
  usaram: frontend-design (2×)". Medido: dado que o pedido usa skill, os vizinhos acertam em 1º 33% e entre
  as 3 em 58% (chute "a mais usada": 19% / 46%). A conta NÃO decide sozinha se precisa de skill: com a
  proporção real (5% dos pedidos), os vizinhos de quase todo pedido não usaram skill.
- **Índice em arquivo**: as conversas do Claude Code somam ~2 GB; a 1ª vez lê tudo em segundo plano, depois só
  as novas ou mudadas (`historico-claude-code.json`). Cada `usou` entra no histórico na hora.
- **Ligar uma recomendada**: botão "ligar" no painel e na aba Memórias → o manual vai inteiro na próxima
  mensagem da conversa (uma vez).
- **Citação encurtada**: "chame a skill brainstorm" libera `brainstorming` (parte do nome com 6+ letras).
- **Processo na aba Memórias** (`ProcessoSkillado.tsx`): histórico → decisão do modelo → trava → o que foi junto.
- **Recomendada × carregada × usada**: recomendada = dica ao agente; carregada = o manual foi junto do pedido;
  usada = o agente abriu a skill (registro `usou`).

## O que faz

A cada mensagem, em paralelo com a escolha de memórias, o Skillado lê:
- o pedido;
- o fim da conversa;
- os arquivos que o agente mexeu na conversa;
- o catálogo das skills (nome e descrição);
- as regras do usuário: linhas "assunto → `skill`" do CLAUDE.md global, do CLAUDE.md do projeto e do AGENTS.md.

Com isso ele:
1. **Indica** até 3 skills, numa linha no topo do pedido (`[SKILLADO] Skills para este pedido: …`).
2. **Carrega sozinho** o SKILL.md da central, quando há certeza (ver a trava abaixo).
3. **Mostra no painel "Skillado"**, na barra lateral acima de Memórias, em verde-água: as indicadas e a carregada.
4. **Registra** a decisão e as skills que o agente de fato usou em `agent-code-local/skillado/registro.jsonl`.
   Esse registro é o gabarito que cresce com o uso.

## Por que um modelo pequeno, e não só conta (como nas memórias)

O gabarito foi tirado do uso real: os pedidos em que o agente usou uma skill nas conversas do Claude Code
deste PC, mais os bancos do app. Foram 165 usos, dos quais 83 pedidos com skill do catálogo de 95; mais 500
pedidos com trabalho e nenhuma skill. Cada caso traz o pedido, o fim da conversa e os arquivos mexidos, sem
nada do próprio turno.

| Abordagem | Certa em 1º | Entre as 3 primeiras | Entre as 20 |
|---|---|---|---|
| Palavras + sentido (e5), só o pedido | 4/83 | 8/83 | 30/83 |
| + conversa, arquivos e vetores centralizados (contra a skill "ímã") | 7/83 | 13/83 | 40/83 |

Mesmo com tudo, a conta não separa pedido com skill de pedido sem skill: a nota da 1ª candidata tem a mesma
distribuição nos dois grupos. Escolher skill é entender o **tipo** de trabalho ("vamos pensar" →
brainstorming), não achar o mesmo assunto, como nas memórias. Por isso o Skillado usa um modelo pequeno
(Haiku 5.5) com o catálogo inteiro no prompt de sistema; o catálogo fica em cache e muda só quando uma skill
ou regra muda.

**Haiku no mesmo gabarito** (83 com skill + 100 sem):

| | Resultado |
|---|---|
| Indica a skill que o agente usou | 37% (31/83) |
| Das indicadas, quantas o agente usou | 24% |
| Indica algo quando o agente não usou nenhuma | 34% |
| "Carregar" sem trava | 15 certas, 32 erradas, 21 em pedidos sem skill |
| Tempo | 3,9 s na mediana, 6 s no p90 (com 4 chamadas em paralelo); 2,4–2,7 s sozinho |

O gabarito mede o que o agente **fez**, não o que deveria ter feito. Muitas vezes o agente ignorou as regras
do usuário (por isso o CLAUDE.md manda "usar sem esperar pedido"). Os "erros" do carregar com a regra,
olhados um a um, eram todos casos em que a regra mandava `frontend-design` e o agente preferiu uma skill
vizinha.

## A trava do "carregar sozinho"

Sem trava, o carregar errava 2 de cada 3 vezes e punha até 16 mil caracteres de manual errado no pedido.
O modelo só carrega quando ele escolheu a skill **e** o **pedido** (não a conversa) a cita pelo nome ou bate
com uma regra do usuário. A regra é uma lista de alternativas: "Tela, página, componente, layout ou CSS"
bate com "tela". Fora disso, a escolha fica em observação: registrada como `carregou: false`, para calibrar
com o uso.

## Tempo

O envio espera o Skillado até 2,5 s além das outras etapas de preparo. Na primeira mensagem o catálogo de
skills demora mais que isso, e ele cabe. Quando chega depois:
- a indicação entra pelo gancho nas próximas chamadas do agente;
- o gancho é cortado em 10.000 caracteres, então a que seria carregada vira a ordem "Leia AGORA a skill X
  com a ferramenta Skill";
- o painel é corrigido.

## Conferido ao vivo (versão de teste, 01/12)

- **Pedido "Refaz a tela de cadastro de alunos com layout mais limpo":** indicou `frontend-design` e
  `ui-ux-designer`, e o manual do `frontend-design` foi junto da mensagem (lido no banco: "tem o manual?
  true").
- **Pedidos anteriores sem trava liberada:** o agente usou as indicadas 2 a 3 s depois (registro: `usou`).
- **Chamadas diretas:**
  - "cria uma migration" → `typeorm-migration`;
  - "ok valeu" → nenhuma;
  - "pode seguir" sem contexto → nenhuma.

## Limites e próximos passos

1. **Medir com o uso:** com algumas semanas de `registro.jsonl`, comparar o indicado com o usado depois da
   indicação, e soltar a trava do carregar se a precisão passar de ~80%.
2. **Skills embutidas do CLI** (pptx, xlsx, pdf, dataviz…) não estão no catálogo do Skillado: elas não têm
   SKILL.md nas pastas do app.
3. **Desligar:** só pela variável `AGENT_CODE_SKILLADO=0`. A chave em Configurações vem com a tela de skills
   (instalar e criar), que é a próxima entrega.
4. **Custo:** cerca de 9 mil tokens por chamada, quase tudo o catálogo em cache.

## Arquivos

| Arquivo | Papel |
|---|---|
| `src/main/skillado/indice.ts` | Fichas, regras do usuário (`regrasDoUsuario`, `regraBate`), índice de palavras + sentido (para medição e pré-seleção futura) |
| `src/main/skillado/roteador.ts` | Prompt de sistema (catálogo + regras), prompt do pedido, leitura da resposta |
| `src/main/skillado/skillado.ts` | O serviço da conversa: decide, trava, monta o bloco, registra, trata o atraso |
| `src/main/skillado/eventos.ts` | Eventos para a tela |
| `src/main/agentSession.ts` | Liga o Skillado no envio (`ESPERA_SKILLADO_MS`) e no gancho (`skilladoTardio`) |
| `src/renderer/src/components/PainelSkillado.tsx` | O painel |
| `scripts/skillado/medir.ts`, `medirIA.ts` | As medições acima |
