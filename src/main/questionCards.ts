/**
 * Pergunta do agente como cartão no chat (nenhum modal). O cartão é o evento de chat
 * `question`, reemitido com o MESMO id a cada mudança: o redutor do PC e o do celular
 * fundem pelo id, e ele fica no histórico mostrando a resposta.
 *
 * - Pergunta que TRAVA (AskUserQuestion): `QuestionCards` acompanha o pedido pendente
 *   da sessão — abre com prazo, renova a cada toque, fecha respondida, dispensada ou
 *   sem resposta (prazo, Parar, sessão encerrada).
 * - Pergunta LIVRE (`app_perguntar`): o agente segue trabalhando. Não passa pela fila
 *   de permissões nem tem prazo; a resposta volta pelo mesmo canal de resposta (o id
 *   com o prefixo `livre-` a separa) e entra na conversa como mensagem — no turno em
 *   andamento, ou acordando o agente parado. Dispensar não acorda ninguém, e sem
 *   resposta nunca vira "sim".
 */
import { randomUUID } from 'node:crypto'
import type { AskQuestion, ChatEvent, PermissionResponse, QuestionAnswer, QuestionCardEvent, QuestionCardState } from '../shared/ipc'

type Extra = Pick<QuestionCardEvent, 'deadline' | 'agentId' | 'agentLabel'>

export class QuestionCards {
  private readonly open = new Map<string, QuestionCardEvent>()

  constructor(private readonly emit: (e: ChatEvent) => void) {}

  ask(id: string, questions: AskQuestion[], extra: Extra = {}): void {
    const card: QuestionCardEvent = { kind: 'question', id, questions, estado: 'aberta', ...extra }
    this.open.set(id, card)
    this.emit(card)
  }

  /** Prazo novo depois de um toque no cartão (null: espera sem prazo). */
  renew(id: string, deadline: number | null): void {
    const card = this.open.get(id)
    if (!card) return
    const { deadline: _old, ...rest } = card
    const next: QuestionCardEvent = deadline === null ? rest : { ...rest, deadline }
    this.open.set(id, next)
    this.emit(next)
  }

  /** Fecha o cartão; id que não é pergunta aberta (permissão comum) não faz nada. */
  close(id: string, estado: Exclude<QuestionCardState, 'aberta'>, answers?: QuestionAnswer[]): void {
    const card = this.open.get(id)
    if (!card) return
    this.open.delete(id)
    this.emit({ ...card, estado, ...(answers ? { answers } : {}) })
  }
}

export const PERGUNTA_LIVRE_PREFIXO = 'livre-'
export const RESPOSTA_LIVRE_PREFIXO = '[Resposta à sua pergunta]'

export function isPerguntaLivre(id: unknown): id is string {
  return typeof id === 'string' && id.startsWith(PERGUNTA_LIVRE_PREFIXO)
}

export function abrirPerguntaLivre(questions: AskQuestion[]): QuestionCardEvent {
  return { kind: 'question', id: `${PERGUNTA_LIVRE_PREFIXO}${randomUUID()}`, questions, estado: 'aberta', livre: true }
}

const MAX_ANSWERS = 8
const MAX_TEXT = 2000

/** As respostas como chegaram (tela ou celular), validadas: só texto, com teto. */
export function limparRespostas(raw: unknown): QuestionAnswer[] {
  if (!Array.isArray(raw)) return []
  const str = (v: unknown): string => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '')
  return raw.slice(0, MAX_ANSWERS).flatMap((a) => {
    if (!a || typeof a !== 'object') return []
    const o = a as Record<string, unknown>
    const selected = Array.isArray(o.selected) ? o.selected.map(str).filter((s) => s.trim()).slice(0, 20) : []
    return [{ header: str(o.header), question: str(o.question), selected }]
  })
}

/** O texto que o agente recebe com a resposta de uma pergunta livre. */
export function textoRespostaLivre(answers: QuestionAnswer[]): string {
  const lines = answers.map((a) => `- ${a.question || a.header}: ${a.selected.join(', ') || '(sem resposta)'}`)
  return [
    `${RESPOSTA_LIVRE_PREFIXO} O usuário respondeu à pergunta que você fez sem parar o trabalho:`,
    ...lines,
    'Se isso muda algo do que você já fez seguindo a opção padrão, ajuste.'
  ].join('\n')
}

/** Resposta a uma pergunta livre: o cartão fechado e o texto para o agente (null: dispensada — ninguém é acordado). */
export function responderPerguntaLivre(res: PermissionResponse): { evento: QuestionCardEvent; texto: string | null } {
  const answers = res.behavior === 'allow' ? limparRespostas(res.answers).filter((a) => a.selected.length > 0) : []
  if (answers.length === 0) return { evento: { kind: 'question', id: res.id, questions: [], estado: 'dispensada', livre: true }, texto: null }
  return { evento: { kind: 'question', id: res.id, questions: [], estado: 'respondida', answers, livre: true }, texto: textoRespostaLivre(answers) }
}

export interface EntregaDeps {
  /** Põe o texto no turno em andamento (`AgentSession.injectNow`); false = não há turno. */
  injetar: (convId: string, texto: string) => boolean
  /** Acorda a conversa parada pela fila do composer (`fundo:retomar`). */
  acordar: (convId: string, texto: string) => void
}

/** A resposta entra no turno que está rodando; sem turno, acorda o agente. */
export function entregarResposta(deps: EntregaDeps, convId: string, texto: string): 'turno' | 'acordou' {
  if (deps.injetar(convId, texto)) return 'turno'
  deps.acordar(convId, texto)
  return 'acordou'
}
