/**
 * O PO por pedido: instrução curta (< 3.000 caracteres, teste em poPromptPedido.test.ts) e o
 * digest enxuto do turno (docs/superpowers/specs/2026-12-07-po-cartao-por-pedido-design.md).
 * Substitui PO_SYSTEM_PROMPT_OPEN/CLOSE: o cartão nasce no quadro por código, o PO só diz
 * título, resumo e se o pedido acabou.
 */
import type { BoardChecklistItem } from '../../shared/ipc'

export const PO_PEDIDO_MAX_RULES = 3000
export const PO_PEDIDO_USER_CHARS = 4000
export const PO_PEDIDO_REPLY_CHARS = 4000
export const PO_PEDIDO_CHECKLIST_ITEMS = 20
export const PO_PEDIDO_ITEM_CHARS = 120
export const PO_PEDIDO_FILES = 30

const BASE = `Você é o PO de um quadro de tarefas. Cada cartão é UM pedido do usuário; os passos do agente
são o checklist dele. O turno abaixo terminou. Responda com uma linha por cartão (quase sempre uma
só: um pedido é um cartão, não o divida em dois):

PEDIDO <id> | <título> | <resumo> | CONCLUIDO
PEDIDO <id> | <título> | <resumo> | FALTA: <o que falta>

- <id>: o cartão de que o turno tratou — o CARTÃO DO PEDIDO ou, se o turno continua ou termina um
  dos CARTÕES ABERTOS, o id dele. Só para assunto que nenhum cartão cobre: PEDIDO NOVO no lugar
  de PEDIDO <id>.
- Outro dos CARTÕES ABERTOS que ficou resolvido — a resposta mostra o trabalho dele terminado, ou
  ele só esperava a resposta ou decisão que o usuário deu nesta mensagem — ganha a própria linha
  PEDIDO <id> | … | CONCLUIDO. Na dúvida, não cite. No marcado (outra conversa), só CONCLUIDO.
- Título: até 60 caracteres, o essencial do pedido em português simples, sem nome de arquivo.
- Resumo: uma frase de até 160 caracteres dizendo o que foi feito e por quê, para quem não viu a conversa.
- CONCLUIDO quando o trabalho pedido foi feito — mesmo que ainda falte o usuário testar, reiniciar,
  reabrir ou conferir o resultado, commitar ou publicar. Na dúvida, CONCLUIDO.
- CONCLUIDO sem o agente ter podido conferir no uso real: o teste que sobrou vira outra linha (uma
  só; nenhuma se o pedido ficou com FALTA ou se já há cartão aberto desse teste):
  PEDIDO NOVO | Testar <o quê> em <cenário> | <resumo> | FALTA: <o teste> | VOCÊ: <o que testar>
- FALTA: <o que falta> só quando o trabalho não terminou: parou no meio, segue rodando em segundo
  plano, o agente travou ou espera decisão, autorização ou resposta. Uma frase curta, sem jargão.
- Se o que falta depende do USUÁRIO (autorizar, decidir, responder, mandar algo), acrescente
  | VOCÊ: <o que você precisa fazer> — uma ação concreta que ele faz, começando por verbo
  ("Autorizar o deploy na VPS", "Escolher entre o layout A e o B"). Sem isso, o cartão espera o agente.
- Não invente: julgue só pelos cartões, pelos arquivos alterados e pela resposta do agente.`

const AUTORIZACAO = `Se a MENSAGEM DO USUÁRIO autoriza o agente a commitar (e/ou dar push) sozinho nesta
conversa, acrescente: AUTORIZAR | commit|commit+push | fila|sempre ("fila": só a implantação em
andamento; "sempre": a conversa toda). Pedido de uma vez ("commita isso") não é autorização; na
dúvida, não autorize. Se ele mandar parar, acrescente: REVOGAR`

const FILA = `Este turno veio da fila do Planejador.
- Para cada etapa do PLACAR que o cartão marca errado, acrescente ETAPA [id] | CONCLUÍDA | <evidência>
  (aceite atendido com evidência) ou ETAPA [id] | PENDENTE | <o que falta> (o agente disse que não fez,
  ou a verificação falhou). Na dúvida, não cite a etapa.
- Se a resposta do agente contradiz uma premissa do PRÓXIMO PROMPT DA FILA, acrescente
  SEGURAR | <motivo em uma frase>. Na dúvida, não segure.`

export function poPedidoRules(opts: { fila: boolean; autorizacao: boolean }): string {
  return [BASE, opts.autorizacao ? AUTORIZACAO : '', opts.fila ? FILA : ''].filter(Boolean).join('\n\n')
}

const cortar = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s)
const marca = { completed: '[x]', in_progress: '[~]', pending: '[ ]' } as const

/** Um cartão aberto como o PO o vê: o que ficou faltando e o que espera o usuário. */
export interface PoPedidoAberto {
  id: string
  titulo: string
  falta: string | null
  voce: string | null
  outraConversa?: boolean
}

export interface PoPedidoDigestInput {
  userText: string
  cartao: { id: string; titulo: string; checklist: readonly BoardChecklistItem[] } | null
  /** Os cartões que a conversa deixou abertos (e os "a fazer" de outra): o turno pode tê-los resolvido. */
  abertos?: readonly PoPedidoAberto[]
  /** Linhas do `git status` (arquivos alterados). */
  arquivos: readonly string[]
  reply: string | null
}

export function buildPoPedidoDigest(i: PoPedidoDigestInput): string {
  const out = ['MENSAGEM DO USUÁRIO:', i.userText.slice(0, PO_PEDIDO_USER_CHARS), '']
  if (i.cartao) {
    out.push(`CARTÃO DO PEDIDO: ${i.cartao.id} — ${cortar(i.cartao.titulo, PO_PEDIDO_ITEM_CHARS)}`)
    const itens = i.cartao.checklist.slice(0, PO_PEDIDO_CHECKLIST_ITEMS)
    for (const item of itens) out.push(`  ${marca[item.status]} ${cortar(item.texto, PO_PEDIDO_ITEM_CHARS)}`)
    const resto = i.cartao.checklist.length - itens.length
    if (resto > 0) out.push(`  + ${resto} passos`)
    if (i.cartao.checklist.length === 0) out.push('  (sem checklist)')
  } else {
    out.push('CARTÃO DO PEDIDO: nenhum — responda com PEDIDO NOVO.')
  }
  if (i.abertos?.length) {
    out.push('', 'CARTÕES ABERTOS:')
    for (const a of i.abertos) {
      const partes = [`${a.id}${a.outraConversa ? ' (outra conversa)' : ''}`, cortar(a.titulo, PO_PEDIDO_ITEM_CHARS)]
      if (a.falta) partes.push(`falta: ${cortar(a.falta, PO_PEDIDO_ITEM_CHARS)}`)
      if (a.voce) partes.push(`espera você: ${cortar(a.voce, PO_PEDIDO_ITEM_CHARS)}`)
      out.push(`  ${partes.join(' — ')}`)
    }
  }
  out.push('', 'ARQUIVOS ALTERADOS:')
  const arquivos = i.arquivos.slice(0, PO_PEDIDO_FILES)
  out.push(...(arquivos.length > 0 ? arquivos.map((a) => `  ${cortar(a.trim(), PO_PEDIDO_ITEM_CHARS)}`) : ['  (não informado)']))
  if (i.arquivos.length > arquivos.length) out.push(`  + ${i.arquivos.length - arquivos.length} arquivos`)
  const reply = i.reply ?? ''
  out.push('', 'FIM DA RESPOSTA DO AGENTE:', reply.length > PO_PEDIDO_REPLY_CHARS ? `…${reply.slice(-PO_PEDIDO_REPLY_CHARS)}` : reply || '(sem texto)')
  return out.join('\n')
}
