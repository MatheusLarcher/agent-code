# Documentação do Agent Code (fork)

Por onde começar e o que cada documento responde. Atualizado em 30/11/2026.

## Ordem de leitura

1. **[MEMORIA-E-PENDENCIAS.md](MEMORIA-E-PENDENCIAS.md)** — o estado de agora: o que foi feito, como rodar,
   o que falta. É o primeiro a ler ao retomar o trabalho.
2. **[ARQUITETURA.md](ARQUITETURA.md)** — como o app funciona por dentro. A seção
   "O que esta versão mudou" resume as diferenças deste fork para o original.
3. **[PLANO-CORRECOES.md](PLANO-CORRECOES.md)** — o plano de **correções** (Fases 0 a 5), com o checklist
   no topo e a prova de cada item.
4. **[orquestracao/ARQUITETURA-BUSCA.md](orquestracao/ARQUITETURA-BUSCA.md)** — **como a seleção de memórias
   funciona hoje** (30/11, 0.1.201): memorista → bibliotecário → árvore em degraus → IA só na dúvida, o
   Monitor, o aprendizado, os números e o que mudou em relação ao desenho original.
5. **[orquestracao/CHECKLIST.md](orquestracao/CHECKLIST.md)** — **tudo o que falta**, em ordem de prioridade,
   item por item (o que é, por quê, como fazer, como saber que terminou, custo).
6. **[orquestracao/FIM-DE-SEMANA-2026-11-28-a-30.md](orquestracao/FIM-DE-SEMANA-2026-11-28-a-30.md)** — o que
   foi feito de 28 a 30/11, em ordem, com o que deu errado e como foi corrigido.
7. **[orquestracao/REGISTRO.md](orquestracao/REGISTRO.md)** — todas as decisões (D1…D86) com os números e as
   pendências (P1…P67).
8. **[orquestracao/BANCO.md](orquestracao/BANCO.md)** — o banco de dados: todas as tabelas, local × nuvem
   e o passo a passo do Neon.
9. **[orquestracao/GRAFO-BUSCA.md](orquestracao/GRAFO-BUSCA.md)** — o desenho original das memórias (26/11):
   árvore tema → níveis + observações, grafo em 3 camadas. O estado atual está na ARQUITETURA-BUSCA.
10. **[orquestracao/REGRAS-MEMORIA.md](orquestracao/REGRAS-MEMORIA.md)** — como cada memória é gravada e
   organizada (memorista e bibliotecário).
11. **[superpowers/specs/2026-11-26-orquestracao-memorias-design.md](superpowers/specs/2026-11-26-orquestracao-memorias-design.md)**
   — a especificação de 26/11 (metas, banco, módulos, 7 fases); histórica — o que foi construído está na ARQUITETURA-BUSCA. O **§11** é o
   checklist do que dá para fazer sem o acervo de teste (memorista revisado, bibliotecário, busca no grafo).
12. **Visualizador dos grafos** — `scripts/visualizador-grafo/` (gera uma página fora do repositório, em
   `%USERPROFILE%\agent-code-ambiente\visualizador\`).

## Os dois planos de implementação

| Plano | O que cobre | Situação |
|---|---|---|
| [REDUCAO-CONSUMO-INJECOES.md](REDUCAO-CONSUMO-INJECOES.md) | Cortar os tokens que Memórias, docs e Skillado injetam a cada mensagem | Feito e na branch `reducao-consumo-injecoes`; falta medir numa conversa real e investigar PO/memorista |
| [PLANO-CORRECOES.md](PLANO-CORRECOES.md) | Consertar o que já existe: custo, contexto, atritos do dia a dia, Mac, distribuição | Quase tudo feito no Mac. O que falta depende do Windows ou do uso real |
| [orquestracao/REGISTRO.md](orquestracao/REGISTRO.md) | Funcionalidade nova: decidir o que entra no contexto (ferramentas, skills, memórias, hooks), memórias em níveis, grafo, bibliotecário | **No app desde 28–30/11** (0.1.198–0.1.201): seleção de memórias pela árvore em degraus com IA só na dúvida, Monitor, memorista e bibliotecário. Falta: ver CHECKLIST |

Regra dos dois: **medir antes e depois**, uma mudança por vez, com a bateria rodando 3 vezes ou mais.

## Medição

| Documento | Para quê |
|---|---|
| `scripts/bateria/` | A bateria: 10 tarefas fixas, repetições (`--repeticoes 3`), memórias reais (`--memorias`) |
| `docs/bateria/resultados/` | Resultado de cada rodada. Placar: `node scripts/bateria/placar.mjs <rodada>` |
| [RELATORIO-GARGALOS.md](RELATORIO-GARGALOS.md) | Gargalos medidos nas conversas reais (Windows) |
| [MEDICAO-INICIO-RESPOSTA.md](MEDICAO-INICIO-RESPOSTA.md) e [INICIO-DA-RESPOSTA-RESUMO.md](INICIO-DA-RESPOSTA-RESUMO.md) | Do Enter até a resposta começar |
| [COMPARACAO-PRINCIPAL-TESTE.md](COMPARACAO-PRINCIPAL-TESTE.md) | App principal (congelado) × app de teste, no Windows |

## Decisões de arquitetura (ADR)

| ADR | Título | Situação |
|---|---|---|
| [0001](adr/0001-pre-aquecer-cli.md) | Pré-aquecer o CLI ao digitar | Rejeitado |
| [0002](adr/0002-orquestrador-de-contexto.md) | Orquestrador de contexto | Substituído por `orquestracao/REGISTRO.md` |

## Do projeto original (referência)

| Documento | Conteúdo |
|---|---|
| [REFERENCIA.md](REFERENCIA.md) | Referência arquivo por arquivo |
| [postgresql-persistence.md](postgresql-persistence.md) | Desenho original da persistência em PostgreSQL |
| [PARIDADE-CELULAR.md](PARIDADE-CELULAR.md), `CONTINUIDADE-*.md` | Celular e notas de continuidade do original |

## Como trabalhar

- Rodar no Mac: `npm run dev`. Instalador: `npm run package:mac`.
- Antes de dizer "pronto": `npm run typecheck` e `npx vitest run`.
- Toda mudança visível ao usuário ganha uma linha em `src/shared/novidades.json`.
- Commit só quando o Erick pedir. Push em `erickxc/agent-code` com a conta `erickxc`
  (`gh auth switch -u erickxc`, depois voltar para `erickcardosoitp`).
