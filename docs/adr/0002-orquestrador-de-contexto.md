# ADR-0002 — Orquestrador de contexto

Situação: **substituída** em 25/11/2026 por `docs/orquestracao/REGISTRO.md` (premissas revisadas, decisão D1).

## Em uma frase

Uma peça do app que decide, no início de cada conversa, **o que entra no contexto do agente** —
ferramentas, skills, memórias e hooks — com base no projeto aberto e no uso real do usuário, deixando
o resto disponível sob demanda. O usuário sempre pode fixar ou desligar qualquer item.

## Por que

- Hoje cada peça decide sozinha: o `rea`, o Android e o Chrome têm regras próprias de "sob demanda";
  as skills vão todas pelo catálogo do SDK; as memórias são escolhidas a cada mensagem; os hooks do
  usuário entram sempre.
- Ligar tudo no início custa contexto (no Mac, ~47 mil tokens fixos antes de qualquer trabalho).
- Deixar tudo sob demanda também custa: o agente precisa saber que a ferramenta existe, e ligar uma
  ferramenta no meio da conversa **refaz o cache** (paga o contexto inteiro de novo uma vez).
- O meio-termo certo depende de quem usa: quem faz app Android todo dia quer o Android já ligado.

## Como ele decide

### 1. O inventário

Cada item tem um **custo** (tokens que ocupa no contexto) e um **grupo**:

| Grupo | Exemplos | Custo típico |
|---|---|---|
| Ferramentas | navegador, Chrome, Android, rea, tarefas, memória | de centenas a milhares de tokens por grupo |
| Skills | `frontend-design`, `code-review`… | nome e descrição no catálogo |
| Memórias | arquivos `.md` da pasta de memórias | o texto de cada uma |
| Hooks | os do `~/.claude/settings.json` | não ocupam contexto, mas custam tempo |

### 2. Três níveis

| Nível | O que é | Quem decide |
|---|---|---|
| **Sempre** | Entra em toda conversa | O usuário fixa; o app sugere |
| **Início** | Entra nesta conversa porque o projeto ou o uso indica | O orquestrador, dentro de um orçamento |
| **Sob demanda** | Fica de fora; o agente vê só o nome e liga quando precisa | Padrão para o resto |

O usuário também pode marcar **Nunca** (não entra nem sob demanda).

### 3. Os sinais

- **Projeto aberto:** pasta `android/` ou `gradlew` → Android no Início; `package.json` com React/Next →
  skills de front no Início; projeto sem `.git` → ferramentas de git com prioridade baixa.
- **Uso:** quantas vezes cada ferramenta/skill foi usada **neste projeto** e **no geral**, com peso maior
  para o uso recente (últimos 14 dias).
- **Memórias:** as marcadas `sempre: true` e as mais usadas no projeto têm prioridade. A escolha por
  mensagem (Sonnet 5.5) continua, mas recebe essa prioridade como dica.
- **Orçamento:** o Início tem um teto de tokens (proposta: 25 mil). Passou do teto, os de menor
  prioridade descem para Sob demanda.

### 4. Quando decide

- **No início da conversa:** monta a lista e não muda mais, para não refazer o cache.
- **No meio da conversa:** só sobe item quando o agente pede (sob demanda), um de cada vez.
- **Ao fim de cada conversa:** registra o que foi usado, para a próxima decisão.

### 5. O controle do usuário

Uma tela **Contexto** (Configurações) com cada item, o nível atual e **por que** está ali
("Android no Início: projeto tem pasta android/"). O usuário troca para Sempre, Auto ou Nunca. A decisão
dele sempre vale mais que a do orquestrador.

## Limites conhecidos

- **Hooks:** o app não consegue ligar ou desligar um hook do usuário individualmente; o CLI só aceita
  desligar todos. O orquestrador pode: avisar hook quebrado (já existe), medir o tempo de cada hook e
  oferecer "conversa sem hooks pessoais".
- **Skills:** o catálogo é do SDK; o controle fino é esconder skills (Nunca) e destacar as prioritárias.
- **Aprendizado:** sem uso registrado, o orquestrador começa só com as regras do projeto. Leva alguns dias
  para o uso pesar.

## Como medir se funcionou

Na bateria, com repetições (3 por tarefa) e as memórias reais copiadas:

- contexto inicial (tokens) e cache refeito (vezes que ligou algo no meio);
- nota das tarefas (não pode cair);
- tempo até o primeiro texto;
- quantas vezes o agente precisou ligar algo sob demanda.

## Fases

1. **Registro de uso:** contar o uso de cada ferramenta, skill e memória por projeto (base para tudo).
2. **Regras fixas + controle do usuário:** os três níveis, os sinais do projeto, a tela Contexto.
3. **Prioridade pelo uso:** o uso registrado passa a ordenar o Início.
4. **Memórias com prioridade:** a escolha por mensagem recebe a lista priorizada.

## Perguntas para o Erick

1. O teto de 25 mil tokens no Início está bom para começar?
2. Quais ferramentas você quer como **Sempre** de cara (por exemplo, navegador e tarefas)?
3. A tela Contexto pode ficar em Configurações, ou prefere acesso rápido na conversa?
