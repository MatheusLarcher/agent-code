# Regras da memória (peça 2 do desenho — rascunho de 26/11/2026)

Como cada memória é **parametrizada ao ser gravada**. O memorista segue este arquivo ao gravar;
o bibliotecário segue o mesmo arquivo nas passadas do dia. Base: D6, D8, D9, D23, D25, D26, D27
do `REGISTRO.md`. Nada aqui põe IA no caminho da mensagem.

## 1. Campos de cada memória

| Campo | Quem define | Regra |
|---|---|---|
| **tipo** | memorista | Um destes: instrucao, preferencia, conhecimento, decisao, infra, correcao (já existe no código) |
| **tema** (pasta) | memorista | Reusar a pasta das memórias parecidas (seção 2). Pasta nova só se nenhuma das parecidas servir. No máximo 2 níveis (`tema/subtema/arquivo.md`) |
| **escopo** | memorista | `user` (vale sempre), `project` (só naquele projeto) ou `domain` (um assunto de negócio). Já existe no código |
| **título e gancho** | memorista | O gancho diz QUANDO a memória importa. É o que a busca lê primeiro |
| **ligações** | memorista grava, bibliotecário confere | Ver seção 3. Só entre a memória nova e as parecidas que ele recebeu |
| **nível** | **regra** no início (D9); depois, o bibliotecário (D28) | Ver seção 4. O memorista nunca escolhe o nível |
| **datas** | app | `created_at`, `updated_at`, `last_used_at` (novo) e `use_count` (novo) |
| **versões** | app | Toda alteração vira uma versão nova, com data e autor; dá para voltar atrás (D25) |

## 2. Decisão do memorista antes de gravar (D23, D26)

1. A busca local sem IA (palavras + sentido) entrega as **~10 memórias mais parecidas** com o
   fato. Isso troca a lista de hoje, que mostra só 40 das memórias e é a causa das repetidas.
2. **Mesmo assunto** → **COMPLEMENTA** essa memória (vira uma versão nova; nada se duplica).
3. **O usuário corrigiu** algo que já está salvo → **COMPLEMENTA** a mesma memória com o fato
   correto. O texto antigo fica no histórico de versões.
4. **Conflito sem vencedor claro** → grava e liga as duas com `contradiz`, para a busca trazer
   o conflito (D23). O bibliotecário resolve na passada do dia ou pergunta ao usuário.
5. **Assunto novo** → **NOVA**, na pasta das parecidas mais próximas.
6. Na dúvida, não grava (regra que já vale hoje).

## 3. Ligações

| Ligação | Quando | Uso |
|---|---|---|
| `complementa` | Mesmo assunto, fato acrescentado | Vira versão nova da mesma memória (não é ligação entre duas) |
| `substitui` | Memória antiga deixou de valer | A antiga é aposentada (inativa, nunca apagada) — `supersedes_id` |
| `contradiz` | Dois fatos em conflito, sem vencedor | A busca traz as duas |
| `relacionada` | Assuntos vizinhos | Aresta do grafo (peça 5) |

Ligações por **semelhança** e por **uso conjunto** não são gravadas pela IA: o bibliotecário as
calcula (peça 5).

## 4. Níveis por regra (D9) — limites a calibrar com os dados

| Nível | Regra inicial |
|---|---|
| `fast` | Usada ou criada nas últimas 24 h |
| `curto` | Usada nos últimos 7 dias |
| `medio` | Usada nos últimos 60 dias, ou usada muitas vezes |
| `longo` | O resto |

**Fase 1:** a regra acima. **Fase 2 (D28):** o bibliotecário passa a montar os níveis e o esquema das memórias nas passadas de hora em hora, sempre fora da conversa; a regra fica como conferência.

O nível só muda a **prioridade** na busca; a busca olha todos os níveis (D10). Os limites
(24 h / 7 / 60 dias, "muitas vezes") serão calibrados com o registro de uso (peça 1) e medidos
contra a linha de base D24.

## 5. Bibliotecário (de 1 em 1 hora, fora da conversa)

- Recalcula os níveis pela regra da seção 4.
- Junta repetidas (versão nova na que fica; a outra é aposentada com `substitui`).
- Calcula as ligações de semelhança e de uso conjunto e os grupos (peça 5).
- Confere o que o memorista gravou desde a última passada: pasta errada, repetida ou conflito sem ligação.
- Na fase 2, decide os níveis e o esquema (temas e subtemas) no lugar da regra.
- Nunca apaga: só aposenta. Toda mudança dele vira versão, com ele como autor.

## 6. Em aberto

- Quantas memórias entram por mensagem e o corte de nota (D27: 3–5 + lista de grupos, a medir).
- Limites dos níveis (seção 4).
- Como o bibliotecário pergunta ao usuário quando não consegue resolver um conflito.
