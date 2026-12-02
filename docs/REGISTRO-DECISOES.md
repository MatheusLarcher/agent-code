# Registro de decisões

Base para medir e retreinar as escolhas automáticas do app (memórias, skills, criação de memórias,
bibliotecário). Código: `src/main/decisoes/registroDecisoes.ts`. Começou em 01/12/2026.

## Onde fica

`<pasta local>/decisoes/AAAA-MM-DD.jsonl`, com um arquivo por dia e um evento por linha:
- na Homol: `%APPDATA%\agent-code-homol\agent-code-local\decisoes\`;
- na versão de teste: `%LOCALAPPDATA%\agent-code-dev\userData\agent-code-local\decisoes\`.

Fica só no PC. Arquivos com mais de 180 dias são apagados.

## Formato (esquema v1)

Todo evento tem:

| Campo | O que é |
|---|---|
| `v` | Versão do esquema (1) |
| `id` | Id do evento |
| `em` | Data e hora (ISO, UTC) |
| `app` | Versão do app |
| `tipo` | O que aconteceu (tabela abaixo) |
| `convId` | A conversa |
| `turnoId` | A mensagem do usuário que originou a decisão; é a chave que liga decisão → resultado → rótulos |
| `modelo` | O modelo/regra que decidiu (ex.: `modeloEscolha 2026-11-29-81p`, `claude-haiku-5-5`) |
| `dados` | O resto, por tipo |

### Decisões

| `tipo` | `dados` |
|---|---|
| `memoria.escolha` | `caminho` (`arvore` ou `ia`), `tema`/`temaPor`/`parouEm` (árvore) ou `temasIA`, `enviadas`, `candidatas[]` (`id`, `chance`, `sinais` com as 19 características), `ia` (modelo, escolhidas, tokens, ms), `modeloObservado`, `palavrasPedido`, `temConversa`, `ms` |
| `skill.escolha` | `indicar`, `carregar`, `carregou`, `trava` (`citada`/`regra`/`observacao`), `historico` (skills dos pedidos parecidos, vezes, votos), `palavrasPedido`, `temConversa`, `arquivos`, `catalogo`, `tokens`, `ms` |
| `po.chamada` | `provedor` (`claude`/`gpt-luna`), `estado`, `tokens` (cada chamada do PO; o `modelo` vem no evento) |
| `memoria.criacao` | `op` (create/update/retire), `memoria`, `origem` (`memorista`), `tema` |
| `bibliotecario.acao` | `acao` (tema/juntar/aposentar/datas/gatilhos/catalogo), `memoria`, `detalhe`, `modo` |

### Resultado e rótulos (o que aconteceu depois)

| `tipo` | `dados` | Para que serve |
|---|---|---|
| `turno.resultado` | `ok`, `subtipo`, `ms`, `ferramentas`, `limiteDeUso`, `modelo`, `custoUsd` | O turno deu certo? Quanto custou? |
| `rotulo.reacao` | `reacao` (positiva/negativa/neutra, pela mensagem seguinte), `palavras` | Rótulo implícito: "perfeito" × "não era isso" |
| `rotulo.memoria-lida` | `memoria` | O agente abriu a memória (foi útil) |
| `rotulo.memoria-aberta` | `memoria` | Você abriu a memória no preview |
| `rotulo.skill-usada` | `skill` | O agente usou a skill |
| `rotulo.skill-ligada` | `skill` | Você ligou a skill (rótulo forte: "devia ter vindo") |

## Consultas prontas (DuckDB)

```sql
-- tudo
CREATE VIEW d AS SELECT * FROM read_json_auto('decisoes/*.jsonl', union_by_name = true);

-- caminho da escolha de memórias por dia
SELECT em::DATE dia, dados.caminho, count(*) FROM d WHERE tipo = 'memoria.escolha' GROUP BY ALL ORDER BY 1;

-- reação à resposta, por caminho de escolha de memória
SELECT m.dados.caminho, r.dados.reacao, count(*)
FROM d m JOIN d r ON r.tipo = 'rotulo.reacao' AND r.turnoId = m.turnoId
WHERE m.tipo = 'memoria.escolha' GROUP BY ALL;

-- o agente usou a skill indicada?
SELECT s.turnoId, s.dados.indicar, list(u.dados.skill) usadas
FROM d s LEFT JOIN d u ON u.tipo = 'rotulo.skill-usada' AND u.turnoId = s.turnoId
WHERE s.tipo = 'skill.escolha' GROUP BY ALL;

-- memória mandada e lida pelo agente
SELECT m.turnoId, unnest(m.dados.enviadas) memoria,
       EXISTS (SELECT 1 FROM d l WHERE l.tipo = 'rotulo.memoria-lida' AND l.turnoId = m.turnoId) leu_alguma
FROM d m WHERE m.tipo = 'memoria.escolha';
```

## Próximos passos (docs/MEMORIA-E-PENDENCIAS.md)

1. Script semanal de medição (DuckDB + scikit-learn): acerto, calibração das chances, deriva.
2. Com ~1 mês: LightGBM de ordenação + SHAP contra o modelo atual, validação por conversa.
3. Com 1–5 mil pares: ajustar o e5 com os pares do usuário.
