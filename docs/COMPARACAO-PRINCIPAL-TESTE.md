# Comparação: app principal × app de teste

> **Desde 27/11/2026 o lado "teste" é a Agent Code Homol** (instalada, `%LOCALAPPDATA%\agent-code-homol\pgdata`),
> não mais a cópia de desenvolvimento descrita abaixo. O comparativo ganhou a seção **"Memórias gravadas"**
> (criadas / complementadas / aposentadas por autor: memorista, bibliotecário, curador, sessão). Régua em 27/11:
> o memorista antigo do principal criou 29 e complementou 6. O histórico do bibliotecário fica em
> `%APPDATA%\agent-code-homol\bibliotecario\historico\` (uma cópia por passada, as 50 últimas).
> Atenção: o **curador diário roda nos dois apps** sobre as mesmas conversas de `~\.claude` (curadoria em dobro) — P44.

Decidido em 25/11/2026: **o app principal fica congelado e o app de teste recebe as correções.** Com o uso
real dos dois, um processo diário mede cada um da mesma forma e monta um comparativo lado a lado. Uma correção
só "vale" quando o comparativo mostra o teste melhor.

## Os dois apps

| | Principal | Teste |
|---|---|---|
| O que é | App instalado (`%LOCALAPPDATA%\Programs\agent-code-desktop`) | O código deste repositório, rodando em modo de desenvolvimento |
| Versão | 0.1.185, **congelada** | Sempre a do repositório, com as correções |
| Como abrir | Como sempre | Atalho **"Agent Code TESTE"** na área de trabalho (`scripts/abrir-teste.ps1`) |
| Como reconhecer | Visual normal | Moldura âmbar e selo "TESTE" (`src/main/devWindowMark.ts`) |
| Dados | `%LOCALAPPDATA%\agent-code\pgdata` | `%LOCALAPPDATA%\agent-code-dev\` (pasta, banco e memórias próprios) |
| Conta Claude | A mesma do PC | A mesma do PC |

**Para o principal continuar congelado:** não clicar em "Atualizar agora" nem em "Atualizar quando ficar livre"
(Configurações). A 0.1.191 já está baixada, mas só instala com esse clique (`autoInstallOnAppQuit = false`
em `src/main/appUpdate/appUpdateService.ts:87`).

**Para a comparação valer:** usar os dois em trabalho parecido. Mesmo tipo de pedido, mesmo modelo e mesmo
esforço, de preferência projetos parecidos. Pedido difícil num lado e "oi" no outro não compara nada.

## O processo automático

- **Tarefa do Windows:** "Agent Code - relatorio de uso", **de 30 em 30 minutos, das 9h às 17h**, todo dia.
  Se o PC estiver desligado, roda quando ligar. Ela executa `scripts/analise-conversas/rodar-relatorios.ps1`, que:
  1. analisa o app principal (`analisar.mjs principal`);
  2. analisa o app de teste (`analisar.mjs teste`), se ele já tiver banco;
  3. monta o comparativo (`comparar.mjs`).
- **Só leitura:** cada análise copia o banco do app para uma pasta temporária, lê a cópia num Postgres separado
  (porta 15499) e apaga. Os apps podem estar abertos.
- **Período:** a partir de `AC_DESDE` (padrão 2026-11-25, o dia em que o teste começou), para os dois lados
  medirem o mesmo intervalo.
- **Memória do PC acima de 92%:** a rodada é pulada (a próxima vem em 30 min) e o motivo fica no log.
- **Limpeza:** relatórios com mais de 14 dias são apagados a cada rodada. O comparativo do dia é um arquivo só,
  atualizado a cada 30 min.
- **Rodar na hora:** `powershell -File scripts\analise-conversas\rodar-relatorios.ps1`.

## Onde ficam os resultados (fora do repositório)

`%LOCALAPPDATA%\agent-code\analise-conversas\`
- `principal\analise-<data>.json` e `teste\analise-<data>.json`: tudo de cada app, **com trechos das conversas**.
  Por isso ficam fora do git.
- `comparativo-<data>.md`: a tabela lado a lado, **só números**.
- `ultimo-relatorio.log`: o que aconteceu na última rodada.

## O que é medido (igual nos dois)

| Medida | Como é calculada |
|---|---|
| Tokens por pedido (conversa) | Respostas do modelo sem repetir (por `message.id`), somadas e divididas pelos pedidos |
| Tokens por pedido (observadores) | Sessões de PO, memorista, vigia e título, reconhecidas pelo prompt de abertura e atribuídas ao app pelo horário: começam até 15 min depois de um pedido dele |
| Contexto inicial | O tamanho da 1ª chamada de cada conversa nova (mediana). É o "peso fixo" antes de qualquer trabalho |
| Maior contexto | A maior chamada do período |
| Chamadas por pedido | Respostas do modelo ÷ pedidos |
| Tempo por pedido | Mediana do tempo de cada turno (`conversation_turn_time`) |
| Erros e recusas de ferramenta | Resultado marcado como erro. É recusa quando o texto diz que foi bloqueado |
| Retrabalho | % dos pedidos com correção ou reclamação ("não entendi", "não pedi isso", "de novo", "ficou ruim"…) |
| **Delírios** | Você aponta que o agente inventou algo: "inventou", "isso não existe", "não é verdade", "de onde tirou", "está errado" |
| Terminal colado | Você colou saída de PowerShell porque o agente não conseguiu rodar |
| Resumos de contexto | A conversa estourou e foi resumida no meio |
| Falhas de hook | Hook configurado que falha a cada ação |

## Limites conhecidos

- Retrabalho e delírio são detectados por **palavras-chave**: pegam o que é explícito e erram o sutil. Ao ver
  um número estranho, conferir os exemplos no JSON.
- Com os dois apps usados no mesmo minuto, um observador pode contar para os dois.
- O curador de memórias (diário, sem pedido ligado a ele) não entra na conta dos observadores.
- Com menos de ~20 pedidos num lado, a diferença é ruído.

## Arquivos

| Arquivo | Papel |
|---|---|
| `scripts/analise-conversas/analisar.mjs` | Lê a cópia do banco de um app e grava o JSON |
| `scripts/analise-conversas/metricas.mjs` | As regras de cada medida (teste: `node scripts/analise-conversas/metricas.test.mjs`) |
| `scripts/analise-conversas/comparar.mjs` | Monta o comparativo |
| `scripts/analise-conversas/rodar-relatorios.ps1` | O que a tarefa agendada roda |
| `scripts/abrir-teste.ps1` | Abre o app de teste (o atalho da área de trabalho chama ele) |

**Desligar o processo:** `Unregister-ScheduledTask -TaskName 'Agent Code - relatorio de uso'`.
