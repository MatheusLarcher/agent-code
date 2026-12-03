# Agent Code no Linux

Versão para **Kubuntu / Ubuntu 26.04 LTS, 64 bits (x64)**. É um arquivo só, o
`AgentCode-linux-amd64.deb`, que já traz o motor do agente, o banco de dados e as
skills. O que mais o app precisa (bibliotecas da janela, do navegador do agente,
`git`, `unzip`, a janela de senha do sistema) o próprio instalador baixa sozinho.

> Situação: o pacote foi **gerado e instalado em sistema limpo** (Ubuntu 26.04 no WSL):
> `apt install` sozinho trouxe as 91 dependências, o app abriu pelo WSLg como usuário
> comum, com o sandbox ligado, e a remoção limpou o que o pacote pôs fora de `/opt`.
> Lá não havia chaveiro, então o banco embutido não subiu e o app ficou no banco antigo
> (SQLite); no Kubuntu o chaveiro é o KWallet. Ainda **não** foi conferido num Kubuntu
> de verdade: isso é a conferência abaixo.

## Como instalar

1. Baixe o arquivo:
   <https://github.com/MatheusLarcher/agent-code/releases/latest/download/AgentCode-linux-amd64.deb>
2. Instale de um destes dois jeitos:
   - **Dois cliques** no arquivo `AgentCode-linux-amd64.deb` na pasta Downloads. O Discover
     abre; clique em **Instalar** e digite sua senha.
   - **Uma linha** no terminal (Konsole):

     ```bash
     sudo apt install ~/Downloads/AgentCode-linux-amd64.deb
     ```

3. Abra o **Agent Code** pelo menu de aplicativos (categoria Desenvolvimento).

Atualizações chegam pelo próprio app: quando sair uma versão nova, aparece o botão de
atualizar; o sistema pede sua senha, o app fecha, instala e volta sozinho.

Para desinstalar: `sudo apt remove agent-code-desktop`. As conversas e a pasta de dados
ficam; só o programa sai (e a liberação de administrador, se estava ligada).

## Roteiro manual (uns 5 minutos)

1. **Instalar e abrir:** instale como em "Como instalar" e abra **Agent Code** pelo menu.
   Não instale mais nada pelo terminal: se faltar alguma coisa, anote a mensagem.
2. **Entrar com a conta:** no chat, clique em **Conectar conta** e entre com a sua conta
   Claude no navegador que abrir.
3. **Primeira mensagem:** escreva `oi, em que sistema você está rodando?` e envie. A
   resposta tem que chegar e falar de Linux.

Deu certo? Cole o prompt de conferência abaixo numa conversa nova do Agent Code.

## Levar as conversas do Windows

As conversas vão por **backup**. O app faz um backup do banco por dia e guarda na
pasta de dados, em `backups` (um arquivo `.dump` e um `.json` com o mesmo nome). No
Windows a pasta aparece em **Configurações → Dados → Backups do banco**.

- Se a pasta de dados é a mesma nos dois computadores (sincronizada), os backups do
  Windows já aparecem no Linux, na mesma tela.
- Se não é, copie o par `.dump` + `.json` mais recente para a pasta `backups` da pasta
  de dados do Linux.

Depois, no Linux: **Configurações → Dados → Backups do banco → Restaurar**. Antes de
restaurar, o app guarda o estado atual como backup também.

O que é normal depois da restauração:
- conversa de um projeto **com git**: reencontra o projeto se você clonar o mesmo
  repositório no Linux, mesmo em outra pasta;
- conversa de pasta **sem git**: pede para você apontar a pasta de novo;
- caminhos `C:\…` nas conversas antigas aparecem como texto histórico;
- anexo que apontava para um arquivo do Windows aparece como indisponível;
- as contas **não** vêm junto: entre de novo no Linux (cada sistema guarda as suas).

## Prompt de conferência (colar no Agent Code do Kubuntu)

Copie tudo o que está dentro do bloco e cole numa conversa nova:

```text
Você está no Agent Code instalado neste Kubuntu. Quero uma conferência da versão Linux.
Regras: você SÓ relata. Não corrija código, não instale nada sem eu confirmar e não
apague dados meus. Os itens 5, 6 e 9 mexem na máquina: antes de cada um, me diga o que
vai fazer e espere eu confirmar. Para cada item, responda "passou" ou "falhou" e a
evidência (saída de comando, caminho de arquivo, o que apareceu na tela).

1. Banco embutido: confira que o PostgreSQL do app está no ar (processo postgres do
   pacote em /opt/Agent Code/resources/postgres). Peça para eu fechar e reabrir o app e
   confira que esta conversa continua lá. Sem o postgres no ar, procure "armazenamento
   seguro" no log: o banco embutido guarda a senha dele no chaveiro (KWallet); sem
   chaveiro o app fica no banco antigo (SQLite). Relate qual dos dois aconteceu.
2. Conta salva: depois de reabrir, a conta continua conectada? Diga qual chaveiro o
   app usa (KWallet ou "basic_text"). Se for "basic_text", diga isso: a senha fica sem
   cifra.
3. Sandbox: liste os processos do Agent Code. O principal (/opt/Agent Code/agent-code,
   sem argumentos) NÃO pode ter --no-sandbox, e tem que haver processos --type=zygote. O
   renderer da janela principal (--type=renderer) aparece com --no-sandbox de propósito,
   igual no Windows (a janela usa sandbox: false); só esse pode ter. Confira /opt/Agent Code/chrome-sandbox (dono root) e o perfil do AppArmor em
   /etc/apparmor.d/agent-code: com o perfil carregado (`sudo aa-status | grep agent-code`),
   o normal é permissão 755; 4755 só aparece em sistema sem "user namespaces".
4. Navegador do agente: abra https://example.com pelo navegador do agente e leia o
   título da página.
5. Administrador (CONFIRMAR ANTES): Configurações → Geral → "Acesso de Administrador".
   Ligar (o sistema pede a senha uma vez), rodar `id -u` como root sem pedir senha,
   desligar, e conferir que depois de desligado volta a pedir senha.
6. Restauração (CONFIRMAR ANTES): restaurar o backup trazido do Windows (veja
   docs/LINUX.md, "Levar as conversas do Windows"). Conte as conversas antes e depois
   e compare com o número que aparece no backup.
7. Tela: Configurações NÃO tem "Permitir controle do Windows"; no KDE Plasma tem
   "Permitir controle do computador" (fora do KDE, a opção não aparece). Com ela ligada
   (CONFIRMAR ANTES), peça ao agente para listar as janelas abertas e clicar num botão
   de um programa: na primeira ação de mouse ou teclado o KDE mostra a janela de
   autorização. Em Configurações → "Permitir controle do Chrome", "Instalar para mim"
   não pode citar o Windows. A janela tem os botões
   de fechar, minimizar e maximizar e dá para arrastar pela barra de cima; aceleração
   de hardware ativa (abra a página de GPU do Chromium e diga se a composição está
   "Hardware accelerated" ou "Software only").
8. Medições (anote os números e a decisão):
   a. tempo de abertura do app (do clique no menu até o chat aparecer);
   b. emulador Android: confira o acesso a /dev/kvm (`ls -l /dev/kvm` e `groups`); meça
      o tempo do boot até a tela inicial. Sem KVM, o app tem que mostrar o aviso de
      como liberar;
   c. Escritório 3D aberto 30 s: quadros por segundo.
   Critério: a aceleração fica ligada sem chave nenhuma se a GPU estiver ativa; se o
   Escritório 3D ficar abaixo de 30 quadros por segundo com GPU ativa, relate.
   Rode também: node scripts/medir-linux.mjs (no repositório agent-code clonado) e
   cole a saída.
9. Atualização (CONFIRMAR ANTES): com uma versão nova publicada, clique no botão de
   atualizar. A janela de senha do sistema tem que aparecer, e o app tem que reabrir
   sozinho na versão nova.

Item extra, só informativo: a pasta de dados pode estar sincronizada com o Windows.
Liste as skills e memórias antes e depois de abrir o app aqui. Abrir o app no Linux
NÃO pode remover nenhuma skill nem memória que o Windows usa. Se sumiu alguma, é falha
grave: liste o que sumiu.

No fim, um resumo: quantos itens passaram, quais falharam e o que você viu em cada
falha.
```

## Desempenho (medido)

`node scripts/medir-linux.mjs` mede, no Linux:

- **banco por socket Unix × TCP** — 1.000 gravações pequenas, uma por vez, pelo mesmo
  cliente do app; critério: o socket só fica se for pelo menos 10% mais rápido.
  Medido em 01/12/2026 no WSL2 (Ubuntu 26.04), máquina parada: 5,4% (1.000 × 5) e 2,8%
  (2.000 × 7). **Não passou: o app continua por TCP 127.0.0.1**, igual ao Windows;
- **KVM** do emulador — se `/dev/kvm` existe e se o seu usuário pode usá-lo (sem
  acesso, o app avisa ao ligar o emulador e mostra o comando que libera; não muda nada
  sozinho);
- **janela e Escritório 3D** — roteiro para medir no Kubuntu (o app não força Wayland
  nem chave de GPU).

## O que ainda não existe no Linux

- **Controle do computador fora do KDE Plasma** (GNOME, XFCE e outros): o controle de
  mouse, teclado e leitura de outros programas só existe no KDE Plasma, por meio do
  KWin e do portal de área de trabalho remota. Ligue "Permitir controle do computador"
  em Configurações; na primeira ação o KDE pede autorização. O pacote .deb instala o
  `python3` e o `python3-dbus` que o ajudante usa, e recomenda o `spectacle`.
- Atualização rápida em segundo plano (a do Windows): no Linux a atualização usa o
  instalador do sistema e pede a senha.
