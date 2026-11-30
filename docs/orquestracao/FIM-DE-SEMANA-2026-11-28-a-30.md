# Fim de semana de 28 a 30/11/2026 — o que foi feito na seleção de memórias

Este documento conta, em ordem e para quem não acompanhou as conversas, **tudo o que foi feito no
Agent Code entre sábado (28/11) e segunda de manhã (30/11)**: o que mudou, por que mudou, o que foi
medido, o que deu errado e como foi corrigido. A arquitetura resultante está descrita em
[`ARQUITETURA-BUSCA.md`](ARQUITETURA-BUSCA.md); o que falta, em [`CHECKLIST.md`](CHECKLIST.md); os
números completos de cada decisão (D55–D85), no [`REGISTRO.md`](REGISTRO.md).

**Em uma frase:** a escolha de memórias saiu de "o Sonnet lê tudo, a cada mensagem" para "o algoritmo
desce em degraus pela árvore do usuário e decide sozinho em ~2 de cada 3 mensagens; a IA só entra na
dúvida", com um Monitor que mostra cada escolha, e o agente passou a começar a responder sem esperar
etapas que podiam correr em paralelo.

---

## Resultado do fim de semana

| Medida (81 pedidos reais conferidos) | Sexta (27/11) | Segunda (30/11) |
|---|---|---|
| Mensagens que chamam a IA para escolher memórias | todas | **26 de 81 (−68%)** |
| Tokens da escolha por mensagem | ~3,7 mil | **~1,2 mil** |
| Memória necessária que ficou de fora | 5 de 45 | **4 de 45** |
| Quem escolhe | Sonnet lendo o acervo todo | árvore em degraus; Sonnet só na dúvida, vendo 8 |
| Preparo da busca ao abrir o app | 30–38 s a cada abertura | **59 ms** (da 2ª em diante) |
| Ver como a escolha foi feita | não havia | aba Memórias, navegador do PC, linha embaixo de cada mensagem |
| Versão | 0.1.197 | **0.1.201** (Mac; Windows ainda na 0.1.197) |

Ganhos de velocidade da resposta (D81–D83) são **previsões** feitas a partir do log de tempos; ainda
não foram medidos no uso real (item 1 das pendências).

---

## Sábado, 28/11 — bibliotecário com certeza e a escolha nova atrás de opção

**O problema da semana anterior.** O bibliotecário punha tema errado nas memórias (acertava ~15% nas
soltas de um acervo bagunçado) e a escolha de memórias era o Sonnet lendo os cabeçalhos de todas as
memórias a cada mensagem (~3,7 mil tokens).

1. **Bibliotecário só com certeza (D59 → D63–D65).** Primeiro passou a só sugerir; depois voltou a
   gravar o tema, mas só quando o sentido (e5) e as palavras do **catálogo de temas** (`temas.md`,
   editável pelo usuário) apontam o mesmo tema. Testado nas memórias do banco (Neon, só leitura): achou e
   corrigiu um erro que mandaria um projeto de cliente inteiro para o agent-code.
2. **Ordem certa: memorista rearmoniza, depois o bibliotecário (D66, D67).** Memória no formato antigo
   passa primeiro pelas regras do memorista (tema pelo assunto, gatilhos, termos, importância); só
   depois o bibliotecário decide algo mecânico. Teste: 20/20 temas coerentes, US$ 0,12.
3. **Escolha nova atrás de opção (D62 → D68).** Uma busca no computador (palavras + sentido e5, com o
   assunto da conversa pesando 75%) separa 8 candidatas; a IA decide entre elas. Começou com o Haiku
   (v2: 78,6% nos 81 conferidos) e passou ao **Sonnet com a instrução v3** (a memória do trabalho em
   andamento vem junto mesmo em mensagem curta): achou 78% das necessárias (v2: 51%).
4. **Repetidas pelo sentido (P55):** e5 ≥ 0,93 + mesmos números + 40% de palavras em comum; nunca junta
   duas que se contradizem.
5. **Medições que descartaram caminhos:** reordenadores locais (sem ganho, lentos).

## Sábado à noite e domingo, 29/11 — da busca achatada à árvore do usuário

6. **Modelo de decisão em observação (P63, 0.1.198).** Uma regressão logística sobre 19 sinais de cada
   candidata dá a chance de ela ser a certa; no começo só **observa** (o Sonnet decide) e o
   **registro de uso** grava o que cada um faria, sem o texto da mensagem. Bibliotecário passou a usar
   só o e5 (~700 MB de RAM a menos). Regra do grafo: duas memórias que se contradizem nunca vão juntas.
7. **Descartados com medição:** 30 candidatas em vez de 8 (piorou: 82,1% com 92% na IA) e o e5
   compactado (gasta **mais** RAM que o normal neste motor).
8. **Índice com troca atômica** (a mensagem usa o índice anterior enquanto o novo é montado) e a
   **árvore por nível** gerada pelo bibliotecário para leitura (P56).
9. **0.1.199 — a busca nova virou a única** (pedido do usuário: "não tem que ser escolhível"). Primeiro
   teste no app de verdade achou: a busca ficava esperando o download do modelo de sentido (470 MB) na
   1ª mensagem — passou a baixar para a pasta de dados e carregar ao abrir; e no Mac o "Verificar
   agora" procurava atualização no repositório original — passou a ser manual.
10. **O erro de desenho corrigido.** O usuário apontou que a árvore dele (tema → observações/fast → curto
    → médio → longo, IA só se precisar) não estava sendo seguida. Causa: um teste de 27/11 (D56) usou
    "subtemas por Louvain", não a árvore dele, e concluiu errado que descer pela árvore não funcionava.
    Medida a árvore dele: perdia o tema em 32 de 54 casos pela forma de escolher o tema; com o tema
    pela votação das 5 primeiras, **tema certo em 88,9%**. Construída a **descida em degraus** (D72):
    olha os níveis em ordem e **para no primeiro que tem candidata forte**.
11. **Monitor de memórias (D73–D75):** aba "Memórias" com cada passo ao vivo e o tempo de cada etapa;
    depois o grafo animado. **Achado pelo Monitor:** conta Claude extra no Mac dava "Not logged in" ao
    retomar conversa (D76) — corrigido sem nenhuma credencial em arquivo.
12. **A árvore passa a decidir (D77):** chance ≥ 0,8 manda sem IA. Medido: IA cai de 81 para **26**
    chamadas; omissões 4 de 45 (antes 5); sem memória certo 26 de 36 (antes 29).
13. **0.1.200 e um crash.** O grafo ganhou anéis por degrau, mas um nome errado de camada do Sigma 4
    derrubava a tela inteira (tela preta). Corrigido e o grafo ficou protegido (falha vira aviso, não
    tela preta). Outro achado: um app antigo aberto em segundo plano fazia cada versão nova fechar
    sozinha (instância única) — por isso a 1ª correção "não resolveu".
14. **D78 — a IA só no tema.** O usuário perguntou por que memórias de outros temas apareciam junto; a
    IA passou a ver só o tema (e o 2º, se apertado). Previsão de risco feita sem medir: "~11%".
    (Corrigida em 30/11, item 21.)

## Segunda de madrugada e de manhã, 30/11 — Monitor do jeito do usuário e velocidade

15. **Árvore no lugar do grafo (D79, D80).** O usuário achou o grafo ilegível ("isso tá péssimo") e
    escolheu a **árvore de cima para baixo**. Depois pediu: tempos em segundos ("< 1 seg"), **árvore
    completa** (todas as memórias de cada degrau e os temas que perderam), ícone de **mente na cor do
    tipo** da memória, **símbolo e cor do nível**, ícone de **grafo** na estrutura, o grafo de volta como
    2ª visão, o **tempo para achar a memória no topo**, painel **só com tempos médios** ("as contagens
    não mudam nada pra mim") e uma **busca resumida embaixo de cada mensagem** da conversa.
16. **Preparo da busca lento no app (D79):** medido no log — os ~400 gatilhos eram recalculados a cada
    abertura (**38,7 s**). Vetores em disco → **59 ms**.
17. **Monitor no navegador do PC (D79, D85):** servidor só nesta máquina com chave; conferido no app
    instalado (401 sem chave, 403 de outro site, 405 para escrita).
18. **Memorista marca observações** (`"observacao": true` → `nivel: observacao`) e **coleta para o
    modelo destilado** (o registro guarda os sinais quando a IA decide; script e treino com portão nos
    81 conferidos). Tokens reais da IA passaram a ser gravados.
19. **Velocidade da resposta (D81–D83):**
    - a mensagem não espera a IA escolher memórias (espera no máximo 0,3 s; as memórias entram pelo
      gancho quando chegam) — e, no caminho, um defeito: a escolha passava a ver a mensagem atual duas
      vezes; corrigido;
    - o preparo do envio (memórias, skills, projetos, outras conversas) roda em paralelo;
    - o catálogo de skills não espera mais a sincronização do kit quando nada mudou;
    - subagentes passaram pela busca nova (antes: Sonnet lendo tudo).
20. **Temas ligados (P65, D84):** a força entre temas era inútil no e5 (todo par 0,83–0,98);
    recalculada centrando os perfis (−0,31 a 0,16, ordem coerente). Medido: incluir temas ligados no
    que a IA vê não ajuda.
21. **Correção da D78 (D84).** A mesma medição mostrou que, nos casos que vão à IA, **vendo só o tema
    a memória certa ficava de fora em 4 de 8**; com o acervo todo, 7 de 8. Fica **o tema + as 2
    melhores de outros assuntos** (7 de 8, com 2 memórias de fora em vez de ~5). O usuário aprovou
    ("fica assim").
22. **0.1.201** fechada; **nível pelo uso** (memória usada hoje vira fast, D85).
23. **Memórias do Claude Code no servidor:** das 60 memórias dos projetos no Claude Code, 55 já estavam
    no Agent Code; as 4 que faltavam (busca única, modelos, testar nas memórias reais, documentação
    detalhada) foram copiadas para a pasta de memórias e o app as adotou no banco na nuvem (Neon) ao
    abrir. A 5ª (`explicar-simples`) repete uma que já existe e ficou de fora.

---

## O que deu errado e o que se aprendeu

| O que | Como foi percebido | Correção | Lição |
|---|---|---|---|
| Testar a árvore errada (Louvain) e concluir que descer não funcionava (D56) | O usuário: "isso não foi feito nem respeitado" | Árvore dele construída e medida (D72) | Medir o desenho do usuário, não uma variação dele |
| D78 sem medir: "risco ~11%" | Medição dos temas ligados | D84 (tema + 2 de fora) | Toda restrição na escolha se mede nos 81 antes de ligar |
| Crash da 0.1.200 (camada do Sigma) | Tela preta no app | Nome da camada + grafo protegido | Testes não desenham o grafo: conferir numa página de teste no navegador antes de gerar |
| App antigo em segundo plano | Correção "não resolvia" | Fechar o processo certo antes de abrir a versão nova | Conferir qual processo está rodando |
| Grafo ilegível | O usuário | Árvore de cima para baixo | Perguntar o formato antes de desenhar |

---

## Versões e commits

| Versão | Data | Principal |
|---|---|---|
| 0.1.198 | 29/11 | Modelo em observação, registro de uso, bibliotecário só no e5 |
| 0.1.199 | 29/11 | Busca nova única, modelo de sentido na pasta de dados, atualização manual no Mac |
| 0.1.200 | 29/11 | Árvore em degraus decidindo, Monitor (com o crash corrigido em seguida) |
| 0.1.201 | 30/11 | Árvore completa, busca na conversa, resposta mais rápida, subagentes, rede de segurança |

Commits do período, do mais antigo ao mais novo: `969d62b`, `3e7b466`, `a478226`, `6a937d5`,
`b7ed9ed`, `c022368`, `18c1c80`, `a835025` (28/11); `2253b85`, `a754a1f`, `b6b8759`, `68a53b9`,
`c5315c4`, `28517ab`, `9261657`, `424a661`, `03409ba`, `dbeb927`, `a581aa5`, `2781cbf`, `efed19b`
(29/11); `bf97bb0`, `ee5e801`, `578554d`, `0d26a76`, `1567b44`, `1b010ca`, `e5fb4cc` (30/11).

A versão do Windows (Homol) precisa ser gerada no Windows (`npm run package:homol`) e publicada; a
última publicada no GitHub é a 0.1.197.
