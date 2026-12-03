# Quanto tempo o agente leva para começar a responder

Medido em 25/11/2026, no Windows, com a bateria (`scripts/bateria/rodar.mjs`). Ela abre
o app compilado numa instância separada, sem tocar no app instalado. Todos os números
abaixo foram medidos. Nenhum foi estimado.

## Como foi medido

- **Memórias reais.** As 81 memórias do usuário foram **copiadas** para a instância. A
  pasta original só foi lida.
- **Skills reais.** As skills do usuário também foram copiadas.
- **Tarefas.** Foram duas:
  - `oi-2x`: "oi" e, em seguida, uma segunda mensagem;
  - `pergunta-codigo`: uma pergunta sobre o frete de uma loja de exemplo.
  Cada tarefa rodou 3 vezes por cenário. Todas as 18 execuções tiraram nota 100%.
- **Ordem.** Uma rodada por vez: A às 18:53, C às 19:05 e B às 19:15 (horário UTC). Antes
  de cada execução, a bateria esperou a memória do PC ficar abaixo de 80%. No B, a
  memória estava entre 71% e 76% ao abrir.
- **Medidas.** Cada valor é o tempo desde o envio da mensagem:
  - **Pedido chega ao Claude:** quanto o app leva para preparar a mensagem e entregá-la
    ao Claude.
  - **Escolha de memórias:** quanto o Haiku leva para escolher as memórias que vão junto.
  - **Catálogo de skills:** quanto leva para montar a lista de skills.
  - **Subida do CLI:** do momento em que o pedido chega até o Claude ficar pronto.
  - **1º texto:** quando aparece a primeira letra da resposta. É o que o usuário sente.
- **Formato.** Cada célula mostra a mediana e, entre parênteses, a faixa (menor–maior)
  das 3 repetições.

Para refazer as tabelas:
`node scripts/medicoes/resumir-inicio-resposta.mjs A=2026-11-25-18-53-inicio-A B=2026-11-25-19-15-inicio-B C=2026-11-25-19-05-inicio-C`

## A: código atual, com as memórias reais

| Tarefa / mensagem | Pedido chega | Escolha de memórias | Skills | Subida do CLI | 1º texto |
|---|---|---|---|---|---|
| oi-2x · 1ª | 10,5 s (9,3–11,9) | 7,6 s (6,8–8,3) | 2,8 s (2,4–3,5) | 2,6 s (2,4–3,7) | **17,4 s** (14,5–20,8) |
| oi-2x · 2ª | 8,6 s (8,4–9,2) | 7,5 s (7,3–8,0) | 1,1 s (1,1–1,2) | 2,5 s (2,3–2,5) | **12,8 s** (12,3–14,7) |
| pergunta-codigo · 1ª | 10,6 s (10,2–11,3) | 8,0 s (7,7–8,6) | 2,7 s (2,2–2,9) | 2,3 s (2,3–3,1) | **16,7 s** (16,2–16,8) |

Não medido: a qualidade da resposta além da nota da bateria, nem o app instalado.

## B: Haiku sem as configurações do usuário (`settingSources: []`)

O Haiku que escolhe as memórias deixa de carregar os hooks, os servidores MCP e o
CLAUDE.md do usuário e do projeto. Ele só precisa escolher memórias, então nada disso
serve para a tarefa dele.

| Tarefa / mensagem | Pedido chega | Escolha de memórias | Skills | Subida do CLI | 1º texto |
|---|---|---|---|---|---|
| oi-2x · 1ª | 5,8 s (5,2–5,9) | 3,5 s (2,9–3,8) | 2,3 s (2,1–2,3) | 2,1 s (2,0–2,2) | **10,2 s** (10,2–12,6) |
| oi-2x · 2ª | 3,9 s (3,6–5,0) | 3,2 s (2,8–3,8) | 1,0 s (0,4–1,2) | 2,1 s (1,9–2,2) | **7,8 s** (7,1–8,0) |
| pergunta-codigo · 1ª | 6,3 s (5,7–7,0) | 4,0 s (3,6–4,9) | 2,1 s (2,0–2,2) | 2,3 s (2,2–2,6) | **11,3 s** (10,9–11,9) |

Não medido: se as memórias escolhidas pelo B são melhores ou piores para a conversa.
Comparamos só quais memórias foram escolhidas (ver abaixo).

## C: sem memórias

| Tarefa / mensagem | Pedido chega | Escolha de memórias | Skills | Subida do CLI | 1º texto |
|---|---|---|---|---|---|
| oi-2x · 1ª | 2,1 s (2,1–2,9) | 0 (não roda) | 2,1 s (2,1–2,8) | 2,4 s (2,3–2,7) | **7,3 s** (6,9–8,1) |
| oi-2x · 2ª | 1,0 s (0,5–1,0) | 0 (não roda) | 1,0 s (0,5–1,0) | 2,2 s (2,1–2,3) | **4,3 s** (3,9–4,8) |
| pergunta-codigo · 1ª | 2,2 s (2,2–2,5) | 0 (não roda) | 2,2 s (2,1–2,5) | 2,4 s (2,3–2,9) | **7,7 s** (7,3–8,0) |

Não medido: o efeito de ficar sem memórias na resposta. Este cenário serve só de piso
de tempo.

## O que os números dizem

1. **O tempo extra vem das memórias, e quase todo ele é a escolha feita pelo Haiku.**
   Na 1ª mensagem, o 1º texto sai em 17,4 s no A e em 7,3 s no C. A diferença é de cerca
   de 10 s, e a escolha de memórias responde por 7,6 s dela. O catálogo de skills
   (cerca de 2–3 s) e a subida do CLI (cerca de 2,5 s) praticamente não mudam entre os
   cenários.
2. **O B corta a escolha pela metade.** Ela cai de 7,6 s para 3,5 s. O 1º texto chega
   antes:
   - oi-2x, 1ª mensagem: 7,2 s mais cedo;
   - oi-2x, 2ª mensagem: 5,0 s mais cedo;
   - pergunta-codigo: 5,4 s mais cedo.
3. **A escolha se repete em toda mensagem**, inclusive na 2ª: 7,5 s no A e 3,2 s no B.
   A ida até o Claude não é a demora principal.
4. **Mesmo no B, as memórias ainda custam cerca de 3–4 s** em relação ao C. É o tempo
   de o Haiku subir e responder.

## Memórias escolhidas: A × B

As memórias foram lidas do histórico real de cada conversa: as linhas
`--- Memória relevante: … ---` que foram enviadas ao Claude.

| Tarefa · rep · msg | A | B | Iguais? |
|---|---|---|---|
| oi-2x · r1 · 1ª | responder-sempre-em-portugues.md | responder-sempre-em-portugues.md | sim |
| oi-2x · r1 · 2ª | (nenhuma) | (nenhuma) | sim |
| oi-2x · r2 · 1ª | (nenhuma) | responder-sempre-em-portugues.md | **não** |
| oi-2x · r2 · 2ª | responder-sempre-em-portugues.md | (nenhuma) | **não** |
| oi-2x · r3 · 1ª | responder-sempre-em-portugues.md | (nenhuma) | **não** |
| oi-2x · r3 · 2ª | (nenhuma) | (nenhuma) | sim |
| pergunta-codigo · r1 · 1ª | (nenhuma) | (nenhuma) | sim |
| pergunta-codigo · r2 · 1ª | responder-sempre-em-portugues.md | (nenhuma) | **não** |
| pergunta-codigo · r3 · 1ª | medstone/documento-cliente-servicos-numa-linha-so.md<br>responder-sempre-em-portugues.md | medstone/documento-cliente-servicos-numa-linha-so.md | **não** |

**As escolhas diferem em 5 dos 9 casos.** O que se pode dizer com justiça:

- **O A também não é estável.** Com a mesma pergunta, o A ora escolhe
  `responder-sempre-em-portugues.md`, ora não escolhe nada. Por isso, parte das
  diferenças é só a variação normal do Haiku.
- **O B escolhe menos.** Com o A, `responder-sempre-em-portugues.md` foi junto em 5 de 9
  mensagens. Com o B, em 2 de 9. A causa provável: no A, o Haiku lia o CLAUDE.md do
  usuário, e ele reforça a preferência por português. Com 9 amostras, isso é uma
  tendência, não uma prova.
- **Nenhuma memória nova apareceu no B.** O B só deixou de incluir algumas que o A
  incluía.
- **Impacto na resposta:** nesta bateria, todas as execuções tiraram nota 100%. As 6
  respostas do pergunta-codigo (3 do A e 3 do B) vieram em português, com e sem essa
  memória. No oi-2x, a resposta final é só um número, então ela não mostra o idioma.
  Isso não garante o mesmo resultado em outras conversas.

## Decisão

O B ficou no código (`settingSources: []` em `askHaiku`, `src/main/memorySelectionHaiku.ts`).
Ele economiza 5–7 s até a primeira letra em toda mensagem com memórias. O custo é o Haiku
escolher um pouco menos. Se a falta de `responder-sempre-em-portugues.md` incomodar, o
caminho barato é a regra de idioma ficar nas instruções fixas do agente, e não depender
da escolha do Haiku.

## Comparação com a medição base anterior

A base anterior (`2026-11-25-17-21-windows-base`) foi medida sem skills e sem memórias,
uma vez só. Nela, o 1º texto saiu em 14,2 s e 4,8 s no oi-2x (1ª e 2ª mensagem) e em
15,3 s no pergunta-codigo. Hoje, o C (que tem skills) fica em 7,3 s, 4,3 s e 7,7 s. A
base rodou noutro momento, com outra carga na máquina e na rede, e com uma amostra só.
Ela serve de referência, não de comparação direta.

## O que NÃO foi medido

- O app instalado do usuário (por regra, ninguém mexeu nele).
- O Mac.
- Tarefas longas e o tempo total da resposta. Medimos só até a primeira letra.
- Se as memórias escolhidas ajudam ou atrapalham a resposta.
- Variações de rede ao longo do dia. Os cenários rodaram em sequência, não intercalados.
- Mais de 3 repetições por caso. As faixas são estreitas, mas a amostra é pequena.
