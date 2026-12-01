# Skillado — estudo do modelo (01/12/2026)

Objetivo: montar o modelo que decide, por mensagem, quais skills indicar, e saber o que a conta consegue
fazer sem modelo de linguagem.

## Dados

- **Fonte:** as conversas do Claude Code deste PC, com `scripts/skillado/extrair.mjs`.
  - 3.490 conversas e 2.345 pedidos com trabalho de ferramenta.
  - 125 desses pedidos usaram alguma skill (5,3%).
  - 42 pedidos saem do estudo: usaram só skills de fora do catálogo do app (pptx, xlsx… do próprio CLI).
  - Ficam **2.303 pedidos, 83 com skill do catálogo** de 95.
- **Cada pedido traz:**
  - o texto;
  - o fim da conversa antes dele;
  - os arquivos que o agente mexia;
  - as skills já usadas antes na conversa;
  - o rótulo: as skills usadas no turno. Nada do turno entra como sinal.
- **Rótulo = o que o agente fez**, não o que deveria ter feito. É um gabarito ruidoso: o agente às vezes
  ignorou regras do usuário e às vezes usou a skill vizinha.

## Sinais (por par pedido × skill)

`scripts/skillado/exportar.ts`, 218.785 pares:

| Família | Sinais |
|---|---|
| Vizinhos | Votos das skills dos 3/5/10 pedidos mais parecidos de **outras** conversas (e5 centrado, pedido + conversa meio a meio), posição, parcela de vizinhos sem skill, maior semelhança |
| Descrição | Cosseno do pedido e da conversa com a ficha da skill (e5 centrado), posições |
| Palavras | Posição da skill na busca por palavras do pedido, da conversa e dos arquivos |
| Regras do usuário | Uma regra "assunto → `skill`" do CLAUDE.md bate com o pedido / a conversa |
| Conversa | A skill já foi usada antes nesta conversa; alguma skill foi usada |
| Forma do pedido | Nº de palavras, continuação ("pode seguir", "sim, faz"), nº de arquivos, tem conversa |

## Validação

`scripts/skillado/treinar.py`: GroupKFold com 5 dobras **por conversa**. O modelo nunca vê, no treino, a
conversa que está prevendo. Os vizinhos também nunca vêm da mesma conversa. Medidas:
- certa em 1º e entre as 3 primeiras, nos 83 com skill;
- operação com corte: para cada taxa de "fala à toa" nos 2.220 pedidos sem skill (2%, 5%, 10%), quantos
  pedidos com skill ele acerta e com que precisão.

## Resultados

| Abordagem | Certa em 1º | Entre as 3 | À toa 2% → acerta (precisão) | À toa 5% → acerta (precisão) |
|---|---|---|---|---|
| Só vizinhos | 18,1% | 26,5% | 10,8% (64%) | 14,5% (52%) |
| Só descrição (cosseno) | 3,6% | 7,2% | 2,4% (67%) | 2,4% (25%) |
| Só palavras | 8,4% | 16,9% | 8,4% (9%) | 8,4% (9%) |
| Regressão logística, todos | 18,1% | 26,5% | 4,8% (57%) | 7,2% (46%) |
| Gradient boosting, todos | 21,7% | 31,3% | 2,4% (29%) | 6,0% (38%) |

**Quanto vale cada família** (gradient boosting sem ela; com todas: 21,7% em 1º e 31,3% entre as 3):

| Sem | Certa em 1º | Entre as 3 |
|---|---|---|
| vizinhos | **9,6%** | 21,7% |
| skill já usada na conversa | **15,7%** | 32,5% |
| forma do pedido | 19,3% | 30,1% |
| descrição | 19,3% | 33,7% |
| palavras | 18,1% | 32,5% |
| regras do usuário | 22,9% | 31,3% |

**Cascata contra só o Haiku** (274 pedidos que o Haiku respondeu na medição de `medirIA.ts`): o gradient
boosting decide os casos claros, para os dois lados, e o Haiku decide o resto.

| | Cobre a skill usada | Fala à toa | Chama o Haiku |
|---|---|---|---|
| Só Haiku | 29/83 | 35/191 (18%) | 100% |
| Cascata (alto: 5% à toa; calado abaixo do p50) | 24/83 | 30/191 (16%) | 50% |
| Cascata (alto: 5% à toa; calado abaixo do p70) | 20/83 | 19/191 (10%) | 32% |

## Conclusões

1. **O sinal que funciona é o histórico (vizinhos)**, mais "a skill já foi usada nesta conversa". A
   descrição da skill, as palavras e as regras não ajudam a prever o que o agente fez. Comparar o pedido
   com o texto da skill é o caminho errado.
2. **Com 83 exemplos, um modelo treinado não ganha dos vizinhos sozinhos.** O gradient boosting sobe o
   ranking (22% em 1º contra 18%), mas fala com menos precisão. Falta dado, não algoritmo.
3. **A conta sozinha fala pouco e com precisão média:** com só 2% de alarme, acerta 11% dos pedidos com
   skill, com 64% de precisão.
4. **O teto é o rótulo.** "O que o agente fez" mistura acerto com hábito: o Haiku "fala à toa" em 18%, mas
   parte disso pode ser certo (o agente devia ter usado a skill e não usou). Sem um gabarito do que
   **deveria** ser usado, nenhuma medição separa erro do modelo de erro do agente.

## Modelo recomendado

**Cascata, como nas memórias:**
1. **Vizinhos e "já usada na conversa"** (conta, zero tokens, < 50 ms) decidem os casos claros:
   - indicam quando a skill mais votada passa do corte de 2–5% de alarme;
   - ficam calados quando os vizinhos são quase todos "sem skill".
2. **O Haiku** decide o meio, em 30–50% das mensagens.
3. **O histórico cresce com o uso:** cada `usou` do registro do Skillado vira exemplo novo, e a parte da
   conta melhora sem treino.

## O que destrava um modelo melhor

1. **Gabarito do usuário**, como os 81 pedidos conferidos das memórias: 80 pedidos reais, cada um com as
   skills que deveriam ser usadas. É o que permite medir de verdade e calibrar os cortes.
2. **Professor:** rodar um modelo forte (Sonnet) nos 2.303 pedidos para rotular "skills que ajudam". São
   rótulos consistentes em vez do hábito do agente, e os vizinhos e o gradient boosting treinam sobre eles
   (destilação, o mesmo plano do modelo das memórias). Medir o professor contra o gabarito do item 1 antes
   de confiar.
3. **Mais histórico:** o Mac e o uso do próprio app (`registro.jsonl`).

## Reproduzir

```
node scripts/skillado/extrair.mjs casos.json
npx esbuild scripts/skillado/exportar.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/skillado/.exportar.tmp.mjs
node scripts/skillado/.exportar.tmp.mjs <pasta-skills> <pasta-modelos> casos.json pares.csv
python scripts/skillado/treinar.py pares.csv casos.json [respostas-haiku.json] [--exportar modelo.json]
```
