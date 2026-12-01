<h1 align="center">Agent Code</h1>

<p align="center">
  <b>Você pede. Ele faz. E você vê cada passo acontecendo.</b>
</p>

<p align="center">
  Um app para Windows que dá ao <b>Claude Code</b> a interface que ele merecia:<br>
  chat, um navegador que o próprio agente usa, planejamento visual, quadro de tarefas e o mapa do seu projeto — tudo numa janela só.
</p>

<p align="center">
  <img alt="Windows" src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?style=flat-square">
  <img alt="Claude Code" src="https://img.shields.io/badge/Claude%20Code-agente%20de%20verdade-D97757?style=flat-square">
  <img alt="Português" src="https://img.shields.io/badge/idioma-portugu%C3%AAs-2EA043?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/MatheusLarcher/agent-code/releases/latest/download/AgentCode-setup.exe">
    <img alt="Baixar o Agent Code para Windows" src="https://img.shields.io/badge/⬇%20Baixar%20para%20Windows-instalador%20grátis-2EA043?style=for-the-badge">
  </a>
  <a href="https://github.com/MatheusLarcher/agent-code/releases/latest/download/AgentCode-linux-amd64.deb">
    <img alt="Baixar o Agent Code para Linux" src="https://img.shields.io/badge/⬇%20Baixar%20para%20Linux-Ubuntu%20e%20Kubuntu-2EA043?style=for-the-badge">
  </a>
</p>

<p align="center">
  <img src="docs/media/comercial.gif" width="900" alt="Comercial do Agent Code: não sabe programar? Não entende de IA? Nem precisa. Você pede em português e ele cria o cardápio do site, abre no navegador e testa o carrinho sozinho. Sites, apps, planilhas e PDFs. Grátis e open source.">
</p>

## Nunca programou? Este app é para você.

Imagine ter um assistente no computador que **não só responde, mas faz o trabalho**. Você escreve o que precisa, do jeito que falaria com uma pessoa, e ele coloca a mão na massa:

- 🌐 *"Cria um site para a minha loja de bolos, com cardápio e botão de WhatsApp."*
- 📊 *"Organiza essa planilha de vendas e me diz qual mês vendeu mais."*
- 📄 *"Transforma essas anotações num PDF bonito para eu mandar para o cliente."*
- 📱 *"Faz um aplicativo simples de lista de compras para o meu celular."*

Você **vê cada passo acontecendo** na tela, sem precisar entender nada de código. Quando fica pronto, aparece um botão **Baixar** com o arquivo. Dá até para falar em vez de digitar, e acompanhar tudo pelo celular.

**Como começar, em 3 passos:**

1. Clique no botão verde **Baixar para Windows** acima.
2. Abra o arquivo baixado (`AgentCode-setup.exe`): instala em um clique, sem assistente, e já abre o app. Dali em diante o próprio app avisa quando houver versão nova e atualiza quando você mandar.
3. Entre com a sua conta [Claude](https://claude.ai) quando o app pedir. Pronto: é só escrever o que você quer.

> O Windows pode mostrar o aviso *"O Windows protegeu o computador"*, porque o instalador ainda não tem assinatura digital. Clique em **Mais informações → Executar assim mesmo**.

**No Linux (Ubuntu ou Kubuntu, 64 bits):** baixe o arquivo pelo botão **Baixar para Linux**, abra o terminal na pasta de downloads e rode o comando abaixo. Ele instala o app e tudo de que ele precisa; o sistema pede a sua senha uma vez.

```bash
sudo apt install ./AgentCode-linux-amd64.deb
```

Depois é só abrir o **Agent Code** pelo menu de aplicativos. As atualizações chegam pelo próprio app, como no Windows.

<p align="center">
  <img src="docs/media/hero.gif" width="900" alt="O agente cria a seção de cardápio de um site de cafeteria, abre no navegador embutido e testa o botão Adicionar">
</p>

<p align="center"><sub>Gravação real, só acelerada nos trechos parados: o agente cria o cardápio de um site de cafeteria fictício, abre no navegador ao lado e testa o carrinho.</sub></p>

---

## <img src="docs/media/icons/chat.svg" width="22" height="22" align="top" alt=""> Converse de um lado, veja o resultado do outro

Você escreve o que quer em português. O agente lê o projeto, escreve o código, **abre o resultado no navegador ao lado e testa sozinho** — e cada ação dele aparece como um cartão no chat, para você acompanhar sem ler log.

Medidor de contexto e estimativa de gasto, nível de esforço, fila de mensagens, rascunho que não se perde, "Tentar de novo" em um clique e perguntas do agente com opções clicáveis. Escolha entre **Opus 5.5**, **Sonnet 5** e **Fable 5.1** — ou deixe no **Automático** (com uma chave TypeSafe).

## <img src="docs/media/icons/compass.svg" width="22" height="22" align="top" alt=""> Planeje antes de construir

A tela mais bonita do app. Clique em **Novo planejamento**, conte a ideia e o **Agent Manager** monta o roteiro com você: questiona, pesquisa e vai registrando tudo num canvas — **uma coluna por etapa**, com cards de requisito, decisão, sugestão (com a fonte), ambiguidade e nota, ligados entre si.

Enquanto houver ambiguidade aberta, nada segue adiante. Quando o plano fechar, **Enviar para implementação** abre uma conversa nova que executa o roteiro etapa por etapa. E o plano fica salvo dentro do seu projeto, em `docs/spec/`, pronto para ir junto no git.

<p align="center">
  <img src="docs/media/planejamento.gif" width="900" alt="O Agent Manager monta 3 etapas e 12 cards ao vivo: cada card sai do chat num fluxo de luz e se constrói no canvas">
</p>

<p align="center"><sub>Gravação real: um pedido, três etapas e doze cards. Cada card sai do chat num fluxo de luz e se constrói na tela, parte por parte.</sub></p>

## <img src="docs/media/icons/map.svg" width="22" height="22" align="top" alt=""> Veja onde o agente está mexendo

No **Mapa do projeto**, cada pasta é um nó e cada arquivo, um ponto. Quando o agente age, **um rastro de luz corre até o arquivo**, o ponto acende na cor da ação (procurou, leu, editou, web) e um balão conta o que está sendo feito. Arquivo novo se monta na tela; arquivo apagado se desfaz.

Mostra os 100 arquivos mexidos mais recentemente, com filtros por mensagem e por tipo.

<p align="center">
  <img src="docs/media/mapa.gif" width="760" alt="Mapa do projeto: rastros de luz saindo da raiz até os arquivos que o agente procura, lê e edita">
</p>

## <img src="docs/media/icons/kanban.svg" width="22" height="22" align="top" alt=""> Um quadro que se arruma sozinho

O **Quadro** mostra o trabalho em **A fazer · Fazendo · Concluído** (ou em lista), só desta conversa ou do projeto inteiro. Um **PO** acompanha o agente: confere o que foi feito e corrige ou cria cartões, sempre dizendo o porquê. Arraste um cartão para "Fazendo" e o agente começa.

<p align="center">
  <img src="docs/media/tela-quadro.png" width="820" alt="Quadro em lista, projeto inteiro: tarefas concluídas agrupadas por conversa, conferidas pelo PO">
</p>

## <img src="docs/media/icons/globe.svg" width="22" height="22" align="top" alt=""> Um navegador que o agente usa de verdade

É um **Chrome real** dentro do app, com perfil próprio por conversa. O agente abre páginas, clica, digita, lê e tira print — e você vê tudo ao vivo (no GIF lá de cima, é ele quem testa o botão "Adicionar"). Viu algo errado na página? Clique em **Selecionar**, aponte o elemento e ele vai direto para o chat.

<p align="center">
  <img src="docs/media/tela-codigo.png" width="900" alt="O agente conta no chat o que mudou e o que testou; ao lado, o site aberto no navegador embutido com o carrinho em 3">
</p>

---

## <img src="docs/media/icons/sparkles.svg" width="22" height="22" align="top" alt=""> E tem mais

| | |
| --- | --- |
| <img src="docs/media/icons/brain.svg" width="18" height="18" align="top" alt=""> **Memória que fica** | O que vale lembrar vira nota em `.md` numa pasta sua — o Memorista anota sozinho. |
| <img src="docs/media/icons/eye.svg" width="18" height="18" align="top" alt=""> **Vigia** | Opcional: levanta as premissas que só você sabe responder, antes que virem retrabalho. |
| <img src="docs/media/icons/lock.svg" width="18" height="18" align="top" alt=""> **Cofre de senhas** | Senhas ficam guardadas num cofre cifrado. |
| <img src="docs/media/icons/mic.svg" width="18" height="18" align="top" alt=""> **Voz** | Dite a mensagem e ouça as respostas em voz alta (com sua chave OpenAI). |
| <img src="docs/media/icons/smartphone.svg" width="18" height="18" align="top" alt=""> **Controle pelo celular** | App Android pareado por QR: acompanhe, mande texto e imagem, aprove permissões, pare o agente. |
| <img src="docs/media/icons/android.svg" width="18" height="18" align="top" alt=""> **Teste no Android** | O agente roda seu app num emulador (janela própria no PC) ou no aparelho e testa por você. |
| <img src="docs/media/icons/repeat.svg" width="18" height="18" align="top" alt=""> **Loop** | Repete o pedido até uma condição ser atendida (até 100 ciclos). |
| <img src="docs/media/icons/leaf.svg" width="18" height="18" align="top" alt=""> **Econômico** | Respostas mais enxutas quando você só quer o essencial. |
| <img src="docs/media/icons/layers.svg" width="18" height="18" align="top" alt=""> **Várias conversas em paralelo** | Cada uma com seu histórico, com busca, organizado por projeto. |
| <img src="docs/media/icons/paperclip.svg" width="18" height="18" align="top" alt=""> **Anexe qualquer coisa** | Imagem, PDF, planilha, zip, código — colando, arrastando ou pelo botão. |
| <img src="docs/media/icons/download.svg" width="18" height="18" align="top" alt=""> **Entregáveis com botão Baixar** | APK, PDF, zip: o que o agente gera vira download no chat. |
| <img src="docs/media/icons/puzzle.svg" width="18" height="18" align="top" alt=""> **Skills** | Digite `/` e use as skills do seu kit. |
| <img src="docs/media/icons/cpu.svg" width="18" height="18" align="top" alt=""> **Outros modelos** | GPT pelo login do ChatGPT (experimental) e Ollama Cloud com a sua chave. |
| <img src="docs/media/icons/monitor.svg" width="18" height="18" align="top" alt=""> **Controle do Windows** | Opcional: o agente opera outros programas do PC por você. |

---

## <img src="docs/media/icons/rocket.svg" width="22" height="22" align="top" alt=""> Comece em 1 minuto

**Jeito fácil (recomendado):** [baixe o instalador](https://github.com/MatheusLarcher/agent-code/releases/latest/download/AgentCode-setup.exe), abra e entre com a sua conta Claude. Todas as versões ficam em [Releases](https://github.com/MatheusLarcher/agent-code/releases).

Você só precisa de Windows 10 ou 11 (64 bits) e uma conta [Claude](https://claude.ai).

**No Linux:** [baixe o pacote](https://github.com/MatheusLarcher/agent-code/releases/latest/download/AgentCode-linux-amd64.deb) e instale com `sudo apt install ./AgentCode-linux-amd64.deb` (Ubuntu ou Kubuntu, 64 bits).

<details>
<summary>Prefere rodar pelo código-fonte?</summary>

1. **Clone** este repositório ou baixe o ZIP (botão **Code → Download ZIP**).
2. Dê **duplo clique no `start.bat`**. Na primeira vez ele instala tudo sozinho e abre o app.
3. **Entre com a sua conta Claude** quando o app pedir.

Além do Windows e da conta Claude, precisa do [.NET SDK 8 ou mais novo](https://dotnet.microsoft.com/download) (o `start.bat` compila um componente do app). Node.js não é obrigatório: se faltar, o `start.bat` baixa uma cópia portátil. Para gerar o seu próprio instalador: `npm run package:win` (sai em `dist/`).

</details>

## <img src="docs/media/icons/code.svg" width="22" height="22" align="top" alt=""> Para devs

Electron + React + TypeScript sobre o **Claude Agent SDK**, com Playwright dirigindo uma janela real do Chrome. Roda nativo no Windows, sem WSL.

- [docs/ARQUITETURA.md](docs/ARQUITETURA.md) — como o app funciona por dentro.
- [docs/REFERENCIA.md](docs/REFERENCIA.md) — referência arquivo por arquivo.

<p align="center"><sub>© Larcher Tech</sub></p>
