# Como funcionam as memórias

As memórias são o que o agente sabe de você e dos seus projetos entre uma conversa e outra: regras, preferências, decisões, caminhos, nomes. Três peças cuidam delas:

- o **memorista** escreve;
- o **bibliotecário** organiza;
- a **árvore de decisão** escolhe, a cada mensagem, quais memórias vão junto para o agente.

O princípio de tudo: **primeiro a matemática, a IA só quando precisa.** Contas no próprio computador são rápidas e não gastam tokens; a IA é chamada só quando a conta não tem certeza.

---

## 1. Memorista — quem escreve

**Quando trabalha.** Ao fim de cada resposta, em paralelo. Ele não atrasa a conversa.

**O que decide.** Se algo do que aconteceu merece virar memória de longo prazo: uma regra que você deu, uma decisão, um caminho do servidor, uma correção ("não é assim, é assim").

**Como evita repetir.** Antes de gravar, ele compara com as cerca de 10 memórias mais parecidas (pelas palavras, sem gastar memória do computador). Se já existe uma sobre o assunto, ele **completa a existente** em vez de criar outra.

**Segredos nunca entram.** Senha, token ou chave vão para um cofre separado; na memória fica só uma marca no lugar.

**Como cada memória é guardada.** Um arquivo de texto com um cabeçalho, que serve para **achar** a memória, e o texto completo embaixo, nunca resumido:

| Campo | Para que serve |
|---|---|
| tipo | Regra, preferência, decisão, conhecimento, infraestrutura ou correção. Vira a cor da memória na aba Memórias |
| tema | O assunto (um projeto, uma área). Só é preenchido com certeza; na dúvida fica vazio para o bibliotecário decidir |
| observação | Marca uma regra permanente do tema. Não envelhece e é olhada primeiro |
| gatilhos | De 3 a 6 jeitos de você pedir algo em que a memória importa, com as suas palavras |
| termos | Nomes, siglas, números e sinônimos |
| importância | De 1 a 5 (5 = esquecer causa erro) |
| datas | Quando foi criada e quando mudou |
| contexto | Em que projeto e fazendo o quê ela nasceu |
| ligações | Outras memórias que ela contradiz ou com as quais se relaciona |

---

## 2. Bibliotecário — quem organiza

**Quando trabalha.** Sozinho, em segundo plano: 5 minutos depois de abrir o app (inclusive depois de cada atualização) e depois de hora em hora. Em Configurações › Memorista há também o botão **Organizar agora**.

**O que ele nunca faz.** Apagar uma memória ou mudar o texto dela. Uma trava confere isso antes de gravar qualquer coisa.

**O que ele faz em cada passada:**

1. **Arruma memórias no formato antigo.** As que ainda não têm gatilhos passam pelas regras do memorista (a IA trabalha em lotes de 10, sem mudar o texto).
2. **Corrige o tema, só com certeza.** O sentido do texto (um modelo de linguagem pequeno, que roda no próprio computador) e as palavras do **catálogo de temas** precisam apontar o mesmo tema. Sem certeza, ele só anota no relatório. O catálogo fica em `bibliotecario/temas.md`, uma linha por tema com as palavras dele; você pode editar, e ele nunca muda uma linha escrita por você.
3. **Junta repetidas.** Duas memórias só são juntadas se o sentido for pelo menos 93% parecido, os números forem os mesmos e pelo menos 40% das palavras forem iguais. A mais nova fica; a outra é aposentada, não apagada. Duas memórias que se contradizem nunca são juntadas.
4. **Completa as datas** que faltam.
5. **Monta a árvore das memórias para leitura** em `bibliotecario/arvore/`: um índice com cada tema e quantas memórias há em cada nível.
6. **Grava um relatório** da passada, com os tokens gastos.

---

## 3. Árvore de decisão — quem escolhe as memórias de cada mensagem

### Preparo (ao abrir o app e quando uma memória muda)

O app monta um índice com as palavras de cada memória, o **sentido** de cada texto e de cada gatilho (modelo `multilingual-e5-small`, ~470 MB, baixado uma vez para a pasta de dados) e as ligações entre memórias. Os cálculos ficam guardados em disco: abrir o app passou de 38,7 segundos para 59 milésimos. Quando uma memória muda, a mensagem usa o índice anterior até o novo ficar pronto.

Cada memória ganha um **nível** pela data mais recente entre criação, mudança e **último uso**:

| Nível | Símbolo | Quando |
|---|---|---|
| Observação | ★ | Regra permanente do tema (não envelhece) |
| Fast | ⚡ | Usada ou mudada nas últimas 24 horas |
| Curto | ● | Até 7 dias |
| Médio | ◐ | Até 60 dias |
| Longo | ○ | Mais de 60 dias |

### A cada mensagem

1. **Palavras-chave.** As palavras da mensagem que existem nas memórias e são raras no acervo (nomes, siglas). Numa mensagem curta como "continua", valem as da conversa.
2. **Tema.** As 5 memórias mais parecidas com a conversa (75%) e a mensagem (25%) votam. Um nome que aponte claramente um tema decide sozinho. Se o segundo tema tiver pelo menos 60% dos votos do primeiro, ele também entra.
3. **Descida em degraus, dentro do tema:** observações e fast → curto → médio → longo → regras gerais. Em cada degrau, um **modelo de decisão** (uma conta com 19 sinais de cada memória: palavras, sentido, posição, tema, importância, idade…) dá a chance de 0 a 1 de ela ser a certa. **Achou chance de 0,8 ou mais: para ali e decide sozinho**, em décimos de segundo. Os degraus de baixo nem são olhados.
4. **A IA só na dúvida.** Quando nenhum degrau tem candidata forte, o Sonnet decide vendo 8 candidatas: as melhores do tema (e do segundo tema, se a votação foi apertada), as regras gerais e **as 2 melhores de outros assuntos**, como rede de segurança. "Nenhuma" é uma resposta válida.
5. **Regras finais.** Memória substituída por outra nunca vai. De duas que se contradizem, vai a mais nova. Memória que já foi na conversa e não mudou não é repetida.

**A resposta não espera.** A mensagem espera no máximo 0,3 segundo pela escolha; se a IA ainda estiver decidindo, as memórias entram no meio da resposta assim que ela termina.

---

## 4. Onde ver tudo isso

- **Embaixo de cada mensagem:** a linha "Achou 2 memórias em < 1 seg · tema projeto-a · decidiu sozinho". Abrindo, passe o mouse numa memória para ver o caminho que a busca fez até ela e o tempo; clique para abrir a memória no Preview. "ver busca" mostra os degraus.
- **Aba Memórias:** a árvore completa de cada escolha, o grafo e os tempos médios de hoje e dos últimos 7 dias. O botão "?" explica as cores e os símbolos; "Abrir no navegador" mostra a mesma tela no navegador do computador.
- **Relatório do bibliotecário:** na pasta de dados do app, em `bibliotecario/`.

---

## 5. A história do estudo — de onde viemos e onde estamos

O seletor de memórias nasceu com o **Haiku** (o código ainda se chama `selectMemoriesWithHaiku`). Quando o estudo começou, em 25/11/2026, ele já usava o **Sonnet 5.5 lendo o cabeçalho de todas as memórias a cada mensagem**. O método combinado foi o de um cientista de dados: medir antes, mudar uma coisa por vez e só manter o que ganhar acima da variação.

| Quando | O que se fez | O que se mediu |
|---|---|---|
| 25/11 | Problema definido: o agente lento e caro, e as memórias entrando sem controle. Pior pedido real: 39 idas ao modelo, 5,7 milhões de tokens, 4 minutos | Uma mensagem no Mac: 7,2 s antes de enviar ao modelo, dos quais ~3,2 s escolhendo memórias |
| 26/11 | Ambiente de teste com 592 memórias e 20 pedidos com gabarito, 3 repetições | Sonnet lendo tudo: nota 93%, **~59,9 mil tokens** e 4,9 s por mensagem. Só matemática (palavras + sentido + recência): nota 63%, **0 tokens**, ~46 ms |
| 27/11 | Metas fixadas. Busca nova + IA de retaguarda nos **81 pedidos reais conferidos por você**. Memorista e bibliotecário novos (cabeçalho com gatilhos) | **3,2 mil tokens** por mensagem (−59% do Sonnet); nota 79% (o Sonnet sozinho: 43%). Ainda abaixo da meta de 90% |
| 28/11 | Bibliotecário só grava tema com certeza; escolha nova atrás de uma opção, primeiro com o Haiku e depois com o Sonnet e instruções novas | Haiku: 78,6% nos 81 pedidos. Sonnet com as instruções novas achou 78% das memórias necessárias (antes 51%) |
| 29/11 | A árvore do jeito que você desenhou: tema → observações e fast → curto → médio → longo, IA só se precisar | Tema certo em 88,9% dos pedidos. Com a árvore decidindo (chance ≥ 0,8), a IA caiu de 81 para **26** chamadas em 81 mensagens |
| 30/11 | A IA vê o tema + as 2 melhores de outros assuntos; preparo guardado em disco; nível pelo último uso | Memória certa entre as 8 da IA: 7 de 8 casos difíceis (só o tema: 4 de 8). Abrir o app: 38,7 s → 59 ms |

**Onde estamos (30/11, nos 81 pedidos reais):**

| Medida | Antes do fim de semana | Agora |
|---|---|---|
| Mensagens que chamam a IA para escolher | todas | 26 de 81 (−68%) |
| Tokens da escolha por mensagem | ~3,7 mil | ~1,2 mil |
| Memória necessária que ficou de fora | 5 de 45 | 4 de 45 |
| Tempo da escolha quando a árvore decide | — | 0,04 a 0,3 s |

**O que ainda falta:**

- Confirmar no uso real os ganhos de velocidade da resposta (por enquanto são **previsões** feitas a partir do registro de tempos).
- Ensinar o modelo de decisão com as escolhas da IA no uso do dia a dia, para ele assumir os casos em que concorda com ela. Um modelo novo só entra no app se for melhor nos seus 81 pedidos.
- Ligar as memórias pelo uso (quais costumam ir juntas) e resumir as de longo prazo.
