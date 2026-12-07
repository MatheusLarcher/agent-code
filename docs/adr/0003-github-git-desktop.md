# ADR-0003 — Conta do GitHub, envio e baixa no app

Status: aceito · Data: 2026-12-04

## Contexto

O app já salvava (commit). Faltava conectar a conta do GitHub, enviar (push) e
baixar (pull) sem expor o token e sem arriscar o trabalho local do usuário.

## Decisão

- **Login:** OAuth Device Flow com o OAuth App próprio "Agent Code" (escopo `repo`,
  sem client secret). O Client ID vem de `AGENT_CODE_GITHUB_CLIENT_ID`; vazio = "Ainda não
  configurado". Com o controle do Chrome ligado, o main preenche o código pela ponte
  da extensão (passos fixos, confere o nome "Agent Code", ~15 s por passo) e cai
  para o modo manual em qualquer dúvida. Só a resposta do Device Flow conclui.
- **Token:** cifrado com `safeStorage` (recusa `basic_text`) na chave local
  `agentcode.github-auth.v1`, não portável no backup. O renderer só vê o login.
- **Credencial no git:** só no ambiente do processo filho (`GIT_CONFIG_COUNT` +
  `http.<url exata>.extraHeader`, helper esvaziado, redirects desligados);
  `GIT_ASKPASS` para git < 2.31. Nunca em argv, `.git/config` ou `remote -v`.
- **Baixar:** `fetch` + `merge --ff-only @{u}`, nunca stash. Recusado = nada muda
  e a tela E oferece pedir ao agente, com os arquivos alterados nos dois lados.
  Bloqueado no main quando o agente trabalha no projeto.
- **Enviar:** só a branch atual para `origin` (`-u` sem upstream), nunca `--force`.
- **Salvar e enviar:** fetch → pull se só há atualizações lá → commit → push. Se o
  push falha, o commit fica e a janela não oferece salvar de novo.
- **Fila ↓N:** no main, projetos visíveis, um por vez, a cada ~5 min; pausa
  minimizado/offline; falha de rede é silenciosa.

- **Outras branches:** só referências já baixadas de `origin`, comparadas com a
  branch atual (commit copiado não conta); conflito testado com `merge-tree`.
  "Trazer" faz merge local, nunca envia, e recusa com agente ocupado ou conflito.

## Consequências

- O teste real depende de registrar o OAuth App e definir o Client ID.
- SSH e outros hosts usam a configuração da própria máquina.
- O `GIT_ASKPASS` em `.cmd` (Windows) não foi exercitado em execução real.
