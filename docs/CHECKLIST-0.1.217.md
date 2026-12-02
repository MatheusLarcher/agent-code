# Checklist — Agent Code oficial 0.1.217 (instalado em 02/12/2026, 11:46)

O Agent Code oficial deste PC saiu da **0.1.213** para a **0.1.217**. A 0.1.217 é a versão do Matheus que já traz a
nossa Homol 0.1.216 junta. Ou seja: tudo o que estava só na Homol (0.1.214 a 0.1.216) chegou agora ao app que o
usuário usa no dia a dia. Este checklist diz o que conferir, como conferir e onde olhar, para cada mudança.

**Importante:** as correções feitas em 02/12 de manhã nesta conversa (repositório renomeado, trava de versão
antiga, "pasta não localizada", travada falsa e tela das contas) **não estão** na 0.1.217. Elas estão só no git e
ficam para a próxima versão. A seção 7 lista o que conferir quando ela sair.

## Onde olhar (oficial)

- Registros: `%APPDATA%\agent-code-desktop\logs\` (`sessions.log`, `memoria.log`, `fila-gravacao.log`,
  `travadas.log`, `atualizacao.log`).
- Registro de decisões (novo no oficial): `%APPDATA%\agent-code-desktop\agent-code-local\decisoes\AAAA-MM-DD.jsonl`.
  Consultas prontas em `docs/REGISTRO-DECISOES.md`.
- Para comparar com antes: relatório de 01/12 em `docs/USO-2026-12-01.md` (Homol 0.1.214).

## 1. Primeiro dia — o app está saudável?

- [ ] O app abriu normalmente depois da atualização e as conversas antigas aparecem (nenhuma sumiu).
- [ ] O banco continua na nuvem e grava: `fila-gravacao.log` com `falhas=0` na maior parte dos minutos.
- [ ] Nenhum erro de turno no `sessions.log` (procurar `error`).
- [ ] A pasta `decisoes` foi criada e recebe eventos a cada mensagem (é a prova de que o oficial agora registra
      as escolhas).
- [ ] Memória do PC: o app não passa de ~2 GB (`Gerenciador de Tarefas`). Ontem a Homol chegou a 2,06 GB.

## 2. Velocidade da mensagem

- [ ] **A mensagem sai mais rápido.** No `sessions.log`, linha `turn-timing`, o campo `enqueued` (tempo até a
      mensagem sair) deve ficar perto de 2–3 s. Hoje cedo, no 0.1.213, ficava entre 2,6 e 5,5 s.
- [ ] **Lista de skills rápida.** Na mesma linha, `skillCatalog` deve cair de 2,3–4,1 s (0.1.213 hoje) para perto
      de 0,1 s (0.1.214+).
- [ ] **Skillado não segura a mensagem.** No registro de decisões, eventos `skill.escolha`: o tempo do Skillado
      (`ms`) pode ser de 4–7 s, mas a mensagem não deve esperar mais que ~0,3 s por ele.

## 3. Skillado (novo no oficial)

- [ ] O painel verde-água do Skillado aparece na barra lateral e mostra as skills indicadas a cada mensagem.
- [ ] O botão "ligar" de uma skill indicada manda o manual dela na próxima mensagem (a skill aparece como
      "na conversa").
- [ ] Medir se o agente **usa** as indicadas: eventos `rotulo.skill-usada` × `skill.escolha` com `indicar`. Ontem
      foi 0 de 5. Se continuar perto de zero, a indicação não está servindo.
- [ ] Tokens do Skillado aparecem nos eventos `skill.escolha` (campo `tokens`).

## 4. Busca de memórias

- [ ] **Anexo não vira assunto.** Mandar uma mensagem com imagem anexada e conferir, na aba Memórias, que o tema
      não foi para um projeto aleatório (antes, a marca do anexo virava a palavra "midia").
- [ ] **Assunto não fica preso.** Numa conversa, mudar de assunto sem citar palavra do catálogo e ver se a busca
      solta o tema antigo (eventos `memoria.escolha`, campos `tema`/`temaPor`).
- [ ] **Palavra do catálogo decide o tema.** Citar um assunto do catálogo (ex.: nome de um projeto) no meio de
      outra conversa: a busca vai direto para ele.
- [ ] **Tempo da busca.** Mediana em `memoria.escolha.ms`. Ontem: 4,8 s (IA ~7 s quando decide). Anotar quantas
      vezes o caminho foi `ia` × `arvore`.
- [ ] Na Ajuda das memórias, aba "Arquitetura completa", aparece a lista de bibliotecas e contas da árvore.

## 5. Sincronização e memórias entre PCs

- [ ] Sem rajadas de recusa "memória já existe" no `memoria.log` (ontem: 54 na Homol e 146 no oficial).
- [ ] As 11 memórias repetidas da pasta antiga `medstone/` continuam fora de uso (foram aposentadas em 02/12; nenhuma
      versão deve trazê-las de volta). Conferir que a pasta `medstone/` da memória segue vazia.
- [ ] Bibliotecário: nenhuma recriação do catálogo de temas (`bibliotecario/temas.md`) a cada passada.
- [ ] A Homol e o oficial continuam com o mesmo número de conversas e memórias ativas.

## 6. Calor do PC e tela

- [ ] Com agentes trabalhando e a janela minimizada, o uso do processador do app cai (as animações param fora de
      vista). Medir no Gerenciador de Tarefas: antes ~30% no processo da tela com agente rodando.
- [ ] O "pensando…" e os carregamentos ficam suaves, sem piscar.
- [ ] A faixa com o modelo e a pasta só aparece no chat quando um dos dois muda.
- [ ] Trabalho em segundo plano: se o app fechar com uma tarefa longa rodando, ao abrir ele retoma ou avisa.
- [ ] Botão de forçar a atualização com agente rodando (pede confirmação). **Pode não estar na 0.1.217**: o commit
      do Matheus veio logo depois do número da versão. Se não aparecer, é da próxima.

## 7. Próxima versão (o que está só no git em 02/12)

Conferir quando sair a versão com estas mudanças:

- [ ] Projeto cujo repositório mudou de nome é achado sozinho no outro PC (ex.: medstone → edgestone).
- [ ] Versões antigas do app param de abrir o banco da nuvem e pedem atualização (migration 19).
      **Antes de publicar:** combinar o número 19 com o Matheus; o oficial só volta a abrir quando ele publicar.
- [ ] O aviso "Pasta do projeto não localizada" não aparece mais em pasta que existe (caso do brandcenter).
- [ ] O registro de travadas não conta janela minimizada (sumiu a "troca de 6,6 min").
- [ ] Contas: o nome da conta em uso aparece escrito ao lado do consumo; no quadro de energia só "nesta conversa" ou
      "trabalhando"; conta sem cota mostra quando volta, sem botão apagado.

## 8. Achados de 02/12 ainda abertos

- [ ] Salvamento segurando a tela (2,2 s e 1,5 s às 11:25, no 0.1.213). Ver se repete na 0.1.217.
- [ ] Três trocas de conta sozinhas entre 11:09 e 11:29. Ver se repete e se foi limite de verdade.
