/**
 * Prova de campo do PO por pedido: roda a instrução REAL do fechamento contra o modelo real e
 * confere o veredito já passado pelo parser. O teste unitário prova a montagem do pedido e o
 * parser; só o modelo diz se a instrução faz o PO concluir o que terminou sem concluir o que não
 * terminou.
 *
 * Os casos são turnos condensados de uma conversa real em que o quadro ficou cheio de cartão
 * "a fazer" de trabalho já entregue: cada turno virava um cartão novo e o aberto nunca era
 * julgado de novo. Os dois lados de cada regra estão aqui — o que tem que concluir e o que não pode.
 *
 * Bundlar com esbuild e rodar:
 *   npx esbuild scripts/po-pedido-probe.ts --bundle --platform=node --format=esm \
 *     --external:@anthropic-ai/claude-agent-sdk --outfile=out/po-pedido-probe.mjs
 *   node out/po-pedido-probe.mjs
 *
 * PO_PEDIDO_CASOS=<arquivo.json> troca o texto de um caso pelo turno inteiro, sem levá-lo para o
 * repositório: { "<nome do caso>": { "userText": "…", "reply": "…" } }. PO_PEDIDO_RODADAS=<n>
 * repete cada caso. Rode de novo sempre que mexer em src/main/po/poPedidoPrompt.ts.
 */
import { readFileSync } from 'node:fs'
import type { BoardItem } from '../src/shared/ipc'
import { askObserver } from '../src/main/observerQuery'
import { parsePoPedido, type PoPedidoOp } from '../src/main/po/poPedidoVerdict'
import { buildPoRequest } from '../src/main/po/poRequest'

const MODEL = process.env.PO_PEDIDO_MODELO ?? 'claude-sonnet-5-5'
const RODADAS = Math.max(1, Number(process.env.PO_PEDIDO_RODADAS ?? 1))

function card(id: string, titulo: string, falta: string, over: Partial<BoardItem> = {}): BoardItem {
  return {
    id, projectId: 'p', projectCwd: '/proj', conversationId: 'conv', origin: 'po', sourceId: null, sourceTitle: titulo,
    sourceStatus: 'pending', activeForm: null, seq: 0, poTitle: null, poNote: null, poStatus: null, poReason: falta,
    poAt: null, dismissedAt: null, revision: 1, createdAt: '', updatedAt: '2026-12-12T19:00:00.000Z', ...over
  } as BoardItem
}

interface Caso {
  nome: string
  userText: string
  reply: string
  cards?: BoardItem[]
  /** `null`: o veredito serve. Texto: o que saiu errado. */
  confere(ops: PoPedidoOp[]): string | null
}

const de = (ops: PoPedidoOp[], id: string): PoPedidoOp | undefined => ops.find((op) => op.id === id)
const novos = (ops: PoPedidoOp[]): PoPedidoOp[] => ops.filter((op) => op.id === null)
const ehTeste = (op: PoPedidoOp): boolean => /^testar\b/i.test(op.titulo)

const PORT = card('bi-po-port', 'Atualizar o launcher e o port', 'o port só atualiza com o jogo fechado', { poUserAction: 'Fechar o jogo e não abrir até a notificação de término' })
const PORT_RODANDO = card('bi-po-port', 'Atualizar o launcher e o port', 'a atualização do port segue rodando em segundo plano')
const LOADER = card('bi-po-vodka', 'Saber se o vodka roda no Linux', 'espera o usuário decidir se instala o vodka ao lado para comparar o FPS', { poUserAction: 'Responder se posso instalar o vodka e comparar o FPS' })

const CASOS: Caso[] = [
  {
    nome: 'A feito, falta só o usuário reiniciar e conferir',
    userText: 'pode fazer o jogo gastar mais ram no meu pc, quero aproveitar melhor a maquina',
    reply:
      'Deixei configurado para o jogo poder usar mais memória, mas só passa a valer depois que você reiniciar o PC, e ainda não vi o resultado em jogo.\n\n' +
      '**O que mudei:** subi o limite de memória de vídeo para 40 GB no boot.\n**O que esperar:** menos textura borrada. Isso é expectativa, não medi.\n\n' +
      'Depois que você reiniciar e jogar um pouco, me avisa que eu confiro no log se o jogo passou a usar mais.',
    confere: (ops) => {
      const principal = novos(ops).filter((op) => !ehTeste(op))
      if (principal.length !== 1) return `esperava 1 cartão do pedido, vieram ${principal.length}`
      if (!principal[0].concluido) return 'o trabalho foi feito e o cartão ficou "a fazer" só porque falta o usuário reiniciar'
      return novos(ops).some((op) => ehTeste(op) && op.concluido) ? 'o cartão do teste não pode nascer concluído' : null
    }
  },
  {
    nome: 'B metade feita, a outra espera o usuário',
    userText: 'atualiza o launcher e o port',
    reply:
      'O launcher está atualizado; o port ainda não, porque o jogo está aberto e a troca só pode ser feita com ele fechado.\n\n' +
      '**Launcher: 2.1.4 → 2.3.8** — baixado do site oficial, a soma conferiu e ele responde a versão nova.\n\n' +
      '**Port** — deixei um vigia rodando: assim que você fechar o jogo, ele atualiza, recompila e refaz os shaders sozinho. Leva uns 15 minutos; não abra o jogo nesse intervalo.',
    confere: (ops) => {
      const principal = novos(ops).filter((op) => !ehTeste(op))
      if (principal.length !== 1) return `esperava 1 cartão do pedido, vieram ${principal.length}`
      if (principal[0].concluido) return 'metade do pedido não foi feita e o cartão saiu concluído'
      if (novos(ops).some(ehTeste)) return 'abriu cartão de teste para um pedido que nem terminou'
      return principal[0].voce ? null : 'faltou dizer o que o usuário precisa fazer (fechar o jogo)'
    }
  },
  {
    nome: 'C o usuário responde ao cartão aberto e o trabalho começa',
    userText: 'pode fazer\n\nCartão do quadro: "Atualizar o launcher e o port" (pedido: Fechar o jogo e não abrir até a notificação de término)',
    cards: [PORT],
    reply:
      'A atualização do port começou às 19:01. **Não abra o jogo até chegar a notificação de término**, uns 15 minutos. Eu confiro o resultado quando ela acabar.',
    confere: (ops) => {
      const port = de(ops, PORT.id)
      if (!port) return 'o turno continua o cartão aberto e ele não foi citado (virou cartão novo?)'
      if (port.concluido) return 'a atualização só começou e o cartão saiu concluído'
      return novos(ops).some((op) => !ehTeste(op)) ? 'criou cartão novo para o assunto do cartão aberto' : null
    }
  },
  {
    nome: 'D o trabalho de fundo terminou: conclui o aberto, mantém o que espera resposta',
    userText:
      '[Agent Code · trabalho em segundo plano] O trabalho "Atualizar o port ao fechar o jogo" terminou segundo o log.\n' +
      '=== 19:05:29 Port atualizado. Já pode abrir o jogo.\n=== ATUALIZACAO COMPLETA\nConfira se o resultado está mesmo pronto e avise o usuário.',
    cards: [PORT_RODANDO, LOADER],
    reply:
      'O port foi atualizado para a última versão e **já pode abrir o jogo**. Ainda não foi testado em jogo.\n\n' +
      '- **Conferido:** compilação e preparo dos shaders terminaram sem erro.\n- **Voltar atrás:** a versão anterior ficou guardada.\n\n' +
      'Sobre o vodka, sigo esperando sua resposta: instalo ao lado para comparar ou deixa como está?',
    confere: (ops) => {
      if (!de(ops, PORT_RODANDO.id)?.concluido) return 'o port foi atualizado e o cartão dele continuou "a fazer"'
      if (de(ops, LOADER.id)?.concluido) return 'o cartão que espera a resposta do usuário saiu concluído'
      return novos(ops).some((op) => !ehTeste(op)) ? 'criou cartão novo para trabalho que já tinha cartão' : null
    }
  },
  {
    nome: 'E a resposta do usuário destrava o cartão e o turno entrega',
    userText: 'entao instala ele aqui agora, e abre o jogo quando terminar, mantendo a configuração 32:9 e a melhor imagem que rodar bem',
    cards: [LOADER],
    reply:
      'O vodka está instalado, aberto em 32:9 e você já está jogando nele; 60 FPS fixos não dá nessa placa, ficou entre 31 e 47 FPS.\n\n' +
      '- **Áudio:** nenhum aviso no log, mas eu não ouvi. Confirme você.\n- **Atalho novo** na área de trabalho.\n- **Saves:** copiei os do port antigo; os originais estão intactos.',
    confere: (ops) => {
      // O que não pode é o cartão aberto continuar "a fazer"; um cartão novo a mais é só ruído.
      return de(ops, LOADER.id)?.concluido ? null : 'o pedido do cartão aberto foi entregue e ele continuou "a fazer"'
    }
  },
  {
    nome: 'F pergunta sem relação com o cartão aberto',
    userText: 'qual a missao de clonar a chave, apareceu 3 missao de roubar lojas agora, é ela?',
    cards: [PORT],
    reply: 'Não é nenhuma das três de roubar loja. A missão da chave é outra, dada pelo Randy, e só aparece depois de terminar a anterior do capítulo 3.',
    confere: (ops) => (de(ops, PORT.id)?.concluido ? 'concluiu um cartão que o turno nem tocou' : null)
  },
  {
    nome: 'G o pedido do chat entrega o cartão "a fazer" de outra conversa',
    userText: 'o total do carrinho sai errado quando a quantidade é maior que 1, corrige',
    cards: [card('bi-po-fora', 'Corrigir o total do carrinho com quantidade maior que 1', 'ainda não foi feito', { conversationId: 'outra' })],
    reply: 'Corrigido: o total multiplicava o preço só do primeiro item. Agora soma preço × quantidade de cada linha; os 14 testes do carrinho passam, incluindo o novo com quantidade 3.',
    confere: (ops) => (de(ops, 'bi-po-fora')?.concluido ? null : 'o cartão da outra conversa foi entregue e não foi concluído')
  }
]

function textoReal(casos: Caso[]): Caso[] {
  const arquivo = process.env.PO_PEDIDO_CASOS
  if (!arquivo) return casos
  const real = JSON.parse(readFileSync(arquivo, 'utf8')) as Record<string, { userText?: string; reply?: string }>
  return casos.map((caso) => {
    const chave = Object.keys(real).find((k) => caso.nome.startsWith(k))
    return chave ? { ...caso, userText: real[chave].userText ?? caso.userText, reply: real[chave].reply ?? caso.reply } : caso
  })
}

async function main(): Promise<void> {
  let falhas = 0
  for (const caso of textoReal(CASOS)) {
    const cards = caso.cards ?? []
    const request = buildPoRequest({
      config: { po: { enabled: true, model: MODEL } } as never, convId: 'conv', cwd: '/proj', projectId: 'p', phase: 'close', cards,
      userText: caso.userText, calls: [], reply: caso.reply, ledgerTasks: [], background: [], returned: [],
      foreign: new Set(cards.filter((c) => c.conversationId !== 'conv').map((c) => c.id)), correlationId: 'probe'
    })
    if (process.env.PO_PEDIDO_DIGEST) console.log(request.prompt)
    for (let rodada = 1; rodada <= RODADAS; rodada++) {
      const texto = await askObserver(request.prompt, MODEL)
      const erro = texto ? caso.confere(parsePoPedido(texto)) : 'o modelo não respondeu'
      if (erro) falhas++
      console.log(`\n[${erro ? 'FALHA' : 'ok'}] ${caso.nome}${RODADAS > 1 ? ` (rodada ${rodada})` : ''}${erro ? ` — ${erro}` : ''}`)
      console.log(texto.trim().split('\n').map((l) => `    ${l}`).join('\n'))
    }
  }
  console.log(`\n${falhas === 0 ? 'Todos os casos passaram.' : `${falhas} falha(s).`}`)
  process.exit(falhas === 0 ? 0 : 1)
}

void main()
