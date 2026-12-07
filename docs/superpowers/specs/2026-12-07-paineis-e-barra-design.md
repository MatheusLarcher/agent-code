# Painel da direita configurável, barra da esquerda em lista única e robô de atualização (design)

Data: 07/12/2026. Aprovado pelo usuário no chat ("pode seguir").

## Objetivo

1. Painel da direita: o usuário escolhe quais painéis aparecem (abas) e a ordem.
2. Barra da esquerda: uma lista só — projetos do GitHub (normal), projetos só locais (outra cor), Chats (grupo no
   fim, recolhido), Sandbox como hoje. Cada projeto: main + tarefas (worktrees), cada uma com suas conversas.
3. Robô que atualiza os repositórios do GitHub ao abrir o app e 1x por dia.

## A. Painel da direita

- Catálogo: Quadro (`board`), Preview (`preview`), Scrum Master (`scrum`), Memórias (`memorias`), Skillado
  (`skillado`). Memórias e Skillado saem do rodapé da barra da esquerda e viram painéis da direita.
- Padrão: Quadro, Preview, Memórias, Skillado (Scrum desligado — o usuário disse que não serve como está).
- "+" no fim das abas abre o catálogo: liga/desliga e ↑↓ para a ordem. Guardado neste PC
  (`localStorage` `agentcode.painelDireito`). Pelo menos um painel fica ligado.
- Se a aba ativa for desligada, a primeira ligada vira a ativa.
- Código: `src/renderer/src/painelDireito/` (modelo puro + catálogo), `RightPaneTabs.tsx` (abas pelo modelo), App
  (render de memorias/skillado com os componentes que já existem).

## B. Barra da esquerda

- Projeto só local (git sem `origin`, ou sem git): selo das iniciais em contorno e apagado + rótulo "local".
  A origem vem de `gitNetworkInfo(cwd).hasOrigin` (já existe), com cache por pasta.
- A seção "Chats" vira um grupo recolhível (fechado por padrão), com o mesmo nome.
- Memórias/Skillado saem do rodapé (ver A).

## C. Robô de atualização

- Main: `src/main/git/autoAtualizar.ts` — para cada pasta: `info` (só GitHub com origin), `pull` do app
  (fetch + merge `--ff-only`, recusa com agente trabalhando, mudança local ou branch divergente). Compara o HEAD antes
  e depois para contar "atualizado". Resultado por pasta: `atualizado` | `em-dia` | `pulado` (motivo) | `local`.
- IPC `git:auto-atualizar` (lista de pastas absolutas, até 100, validadas com zod).
- Renderer: ao carregar os projetos e a cada 24 h; aviso discreto só quando algo foi atualizado
  ("3 projetos atualizados"). Os sinais ↓N do projeto já mostram o que ficou para trás.

## Fora desta rodada

Quadro em lista estilo Orca; chat "Trabalhou por N s" com uma ação por linha.

## Testes

Modelo do painel (padrão, liga/desliga, ordem, mínimo 1, ativa inválida); catálogo (UI); robô com rede dublada
(github vs local, atualizado vs em dia vs pulado); IPC valida entrada; barra: selo local e grupo Chats recolhido.
