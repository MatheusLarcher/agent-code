# Do Enter até a resposta começar — resumo para validar

Data: 25/11/2026. Tudo aqui foi **medido** no app de teste (cópia isolada, com as 80
memórias reais copiadas, sem alterar as originais). Onde algo não foi medido, está escrito.
Detalhe técnico completo: [MEDICAO-INICIO-RESPOSTA.md](MEDICAO-INICIO-RESPOSTA.md).

## 1. O caminho de uma mensagem (hoje)

| # | Etapa | O que acontece | Tempo medido |
|---|---|---|---|
| 0 | Enter | A tela manda a mensagem ao app. Na 1ª mensagem também manda ligar o agente | ~0,3 s |
| 1 | Lista de memórias | Confere se alguma memória mudou | ~0 s |
| 2 | Lista de skills | Atualiza a lista das skills | 2–3,5 s na 1ª; ~1 s depois |
| 3 | Outras conversas / Chrome | Monta os avisos de outras conversas | ~0 s |
| 4 | **Escolha de memórias (Haiku)** | Liga um 2º programa do Claude só para o Haiku escolher quais memórias vão junto. **O envio espera** | **~7,6 s, em toda mensagem** |
| 5 | Monta a mensagem | Junta texto + memórias + listas e entrega ao agente | ~0 s |
| 6 | Agente fica pronto | Hooks do usuário (Codenotch, vigia de RAM) e servidores | ~2,5 s |
| 7 | Claude começa a escrever | O modelo lê e começa a resposta | 1,2–5 s |

Código: `src/main/agentSession.ts` (função de envio, marcas de tempo `memoryCatalog`,
`skillCatalog`, `memorySelection`, `enqueued`, `cliInit`, `firstDelta`) e
`src/main/memorySelectionHaiku.ts` (escolha pelo Haiku).

## 2. Resultado (valor típico de 3 rodadas, do Enter ao 1º texto)

| | A — Antes | B — Com a correção | C — Sem memórias (referência) |
|---|---|---|---|
| "oi", 1ª mensagem | 17,4 s | **10,2 s** | 7,3 s |
| "oi", 2ª mensagem | 12,8 s | **7,8 s** | 4,3 s |
| Pergunta sobre o código | 16,7 s | **11,3 s** | 7,7 s |
| Só a escolha de memórias | 7,6 s | **3,5 s** | ~0 |

As 18 rodadas acertaram a tarefa.

## 3. O que foi descoberto

- **A maior espera é a escolha de memórias** (etapa 4), e ela acontece em toda mensagem.
- Metade desse tempo era o Haiku **carregando coisas de que não precisa**: os hooks e os
  servidores extras do Claude do usuário. O resto é o Haiku pensando (~3 s).
- Os testes antigos não viam isso: a cópia de teste tinha 1 memória, então o Haiku nem rodava.

## 4. A correção (já no app de teste)

Uma linha em `src/main/memorySelectionHaiku.ts`: o Haiku sobe "limpo"
(`settingSources: []`), sem hooks, servidores nem instruções do usuário.
Ganho: **5 a 7 s a menos** antes de cada resposta começar.

## 5. Efeito colateral — precisa da sua decisão

- Com a correção, a memória **"Responder sempre em português"** foi junto em 2 de 9
  mensagens (antes: 5 de 9). Provável causa: o Haiku não lê mais as instruções gerais.
- As respostas **continuaram em português** (6 de 6): o agente principal ainda lê as instruções.
- Mesmo antes, o Haiku variava. Com 9 amostras, parte é acaso.
- **Decidido (25/11): a memória do português vai sempre.** Qualquer memória com
  `sempre: true` no cabeçalho entra uma vez por conversa, sem depender do Haiku.
  Ressalva: no modo TypeSafe ela ainda se repete a cada mensagem (pendente).

## 6. Erros de diagnóstico corrigidos hoje

- Eu disse "3 a 9 s antes do modelo" medindo na cópia sem memórias: errado para o uso real.
- O estudo do pré-aquecimento (ADR-0001, ~1,7 s) não representava o caso real; a decisão de
  não pré-aquecer foi tomada em cima dele. Está anotado lá e **deve ser revista** com estes números.
- Uma soma minha (25–35 s) ficou acima do medido (14,5–21 s).

## 7. O que ainda não foi medido

- Por que a lista de skills leva 2–3,5 s na 1ª mensagem.
- Se o agente principal começa a ligar durante as etapas 1–4 ou só depois.
- Por que o Haiku sozinho (fora do app) levou 13–16 s e dentro do app 7–8 s.
- O app instalado (congelado na 0.1.185) e o Mac.

## 8. Próximos passos possíveis

1. Decidir o efeito colateral (seção 5).
2. Rodar a escolha de memórias **junto** com a subida do agente, em vez de antes.
3. Investigar a lista de skills na 1ª mensagem.
4. Rever a decisão do pré-aquecimento (ADR-0001).
