import { PO_MAX_CALLS, PO_MAX_USER_CHARS, type PoCall } from './poPrompt'
import { isEmptyLog, logSize, PO_MAX_SECTION_CHARS, type PoTurnLog } from './poTurnText'

/**
 * A fila dos turnos que o cooldown adiou — funções PURAS: recebem a fila e o
 * turno e devolvem a fila nova, sem tocar em nada do que receberam. Quem guarda
 * a fila (uma por fase, por conversa) é `Po`; aqui só vivem as regras de como
 * ela cresce, é consumida e é devolvida, com os mesmos tetos do digest.
 */

/** A fila dos turnos que ainda não passaram pelo PO. */
export interface PoDeferred {
  texts: string[]
  calls: PoCall[]
  /** A última resposta do agente entre os turnos da fila — só a mais recente
   *  importa, então a fila guarda uma só (ver `newestReply`). */
  reply?: string | null
  /** O texto de cada turno adiado (mensagens e resposta final), em ordem — só
   *  no fechamento: é o que o PO lê, turno a turno, com rótulo. */
  turns?: PoTurnLog[]
}

/** Evidence captured synchronously with a result, before board ingestion yields. */
export interface PoTurnSnapshot {
  userText: string
  /** Só no fechamento: as ferramentas do turno e o git de antes (poEscrita.ts). */
  tools?: readonly string[]
  gitAntes?: Promise<string | null>
  cwd: string
  calls: readonly PoCall[]
  /** A resposta final do agente, inteira: a do turno no fechamento, a do turno
   *  ANTERIOR na abertura. Ausente/`null` quando não houve texto final. */
  reply?: string | null
  /** Só no fechamento: o que o agente principal escreveu no turno antes da
   *  resposta final, em ordem (`splitTurnText`). */
  messages?: readonly string[]
  /** Os turnos adiados que este julga junto (só a mescla os preenche). */
  earlier?: readonly PoTurnLog[]
  /** O que rodava em segundo plano no instante do `result` (só o fechamento
   *  real o tem). NÃO entra na fila: é estado, não evidência — o turno
   *  adiado é julgado depois, com o snapshot de quando for julgado. */
  background?: readonly string[]
}

/** O teto de MEMÓRIA dos textos de turno na fila: o digest corta as mensagens no
 *  teto de seção, então guardar muito mais que isso é só memória gasta. Descarta
 *  o turno mais antigo — o mais novo, cuja resposta é a final, fica sempre. */
const PO_MAX_QUEUED_TURN_CHARS = 2 * PO_MAX_SECTION_CHARS

/** Das duas respostas, a do lado MAIS NOVO — caindo para a mais antiga só
 *  quando a nova não existe (o turno sintético do flush não tem resposta). */
function newestReply(newer: string | null | undefined, older: string | null | undefined): string | null {
  return newer || older || null
}

/** Vários pedidos num digest só, numerados: sem a numeração o modelo lê a
 *  emenda como um pedido único e responde por um só. */
export function joinRequests(texts: string[]): string {
  if (texts.length <= 1) return texts[0] ?? ''
  return texts.map((text, index) => `(${index + 1}) ${text}`).join(' ')
}

/** O texto do próprio turno como log; `null` quando o turno não escreveu nada. */
function turnLog(turn: PoTurnSnapshot): PoTurnLog | null {
  const log = { messages: [...(turn.messages ?? [])], reply: turn.reply ?? null }
  return turn.messages === undefined || isEmptyLog(log) ? null : log
}

/** Junta os logs em ordem, sem os vazios, dentro do teto de memória. */
function joinLogs(...groups: (readonly PoTurnLog[] | PoTurnLog | null | undefined)[]): PoTurnLog[] {
  const logs = groups.flatMap((group) => (Array.isArray(group) ? group : group ? [group] : [])) as PoTurnLog[]
  const kept = logs.filter((log) => !isEmptyLog(log))
  while (kept.length > 1 && kept.reduce((sum, log) => sum + logSize(log), 0) > PO_MAX_QUEUED_TURN_CHARS) kept.shift()
  return kept
}

/** Aplica os tetos do digest a uma fila montada do zero (os arrays recebidos
 *  já são cópias): descarta do mais ANTIGO, que é quem está na frente. */
function capped(texts: string[], calls: PoCall[], reply: string | null = null, turns: PoTurnLog[] = []): PoDeferred {
  while (texts.length > 1 && texts.join(' ').length > PO_MAX_USER_CHARS) texts.shift()
  if (calls.length > PO_MAX_CALLS) calls.splice(0, calls.length - PO_MAX_CALLS)
  const base: PoDeferred = reply ? { texts, calls, reply } : { texts, calls }
  return turns.length > 0 ? { ...base, turns } : base
}

/** Guarda o turno que o cooldown pulou, na fila DESSA fase — com os mesmos
 *  tetos do digest, para o acumulado não crescer com o número de turnos
 *  pulados. */
export function defer(queue: PoDeferred | null, turn: PoTurnSnapshot): PoDeferred {
  return capped(
    [...(queue?.texts ?? []), turn.userText],
    [...(queue?.calls ?? []), ...turn.calls],
    newestReply(turn.reply, queue?.reply),
    joinLogs(queue?.turns, turnLog(turn))
  )
}

/**
 * Junta os turnos pulados ao turno de agora, DENTRO do orçamento do digest.
 *
 * O teto tem que ser aplicado aqui, e descartando do mais ANTIGO para o mais
 * novo: entregar tudo concatenado faria o acumulado cheio empurrar para fora
 * justamente o pedido que acabou de chegar — o oposto do que este acúmulo
 * existe para fazer. O pedido de AGORA entra sempre, mesmo quando sozinho já
 * estoura o teto (aí ele é cortado pelo meio, mas continua sendo ele). Nas
 * ações vale o mesmo critério: as mais recentes sobrevivem, porque a evidência
 * do fim é a que decide o que terminou.
 *
 * O texto dos turnos segue a mesma ordem: o turno mais novo com texto é o
 * ATUAL (as mensagens dele e a resposta final), e os anteriores vão em
 * `earlier`, cada um com a própria resposta — menos a que virou a final, que
 * não se repete.
 */
export function mergeDeferred(deferred: PoDeferred | null, turn: PoTurnSnapshot): PoTurnSnapshot {
  if (!deferred || (deferred.texts.length === 0 && deferred.calls.length === 0 && !deferred.turns?.length)) return turn
  const kept = [...deferred.texts, turn.userText].filter((text) => text.trim().length > 0)
  while (kept.length > 1 && joinRequests(kept).length > PO_MAX_USER_CHARS) kept.shift()
  const reply = newestReply(turn.reply, deferred.reply)
  const own = turnLog(turn)
  const logs = joinLogs(deferred.turns, own)
  // O turno sintético (sem `messages`) não tem texto próprio: o atual é o último
  // adiado. Um turno real que não escreveu nada deixa os adiados todos em `earlier`.
  const lastIsCurrent = own !== null || turn.messages === undefined
  const current = lastIsCurrent ? logs.at(-1) : undefined
  const earlier = (lastIsCurrent ? logs.slice(0, -1) : logs).map((log) => (log.reply === reply ? { ...log, reply: null } : log))
  return Object.freeze({
    userText: joinRequests(kept) || turn.userText,
    cwd: turn.cwd,
    calls: Object.freeze([...deferred.calls, ...turn.calls].slice(-PO_MAX_CALLS)),
    reply,
    ...(turn.messages !== undefined || logs.length > 0 ? { messages: Object.freeze([...(current?.messages ?? [])]) } : {}),
    ...(earlier.length > 0 ? { earlier: Object.freeze(earlier) } : {})
  })
}

/**
 * Devolve à fila o acumulado que esta análise pegou e não chegou a auditar.
 *
 * Sem isso, uma falha depois da retirada (Claude indisponível, Luna sem
 * configuração, quadro rejeitando a escrita) apaga para sempre turnos que
 * NUNCA passaram pelo PO — exatamente o buraco que o acúmulo tapa. Tirar da
 * fila é um empréstimo até a análise terminar, não uma baixa.
 *
 * Sem nada a devolver, a fila volta como estava (inclusive `null`).
 */
export function restoreDeferred(queue: PoDeferred | null, taken: PoDeferred): PoDeferred | null {
  if (taken.texts.length === 0 && taken.calls.length === 0 && !taken.turns?.length) return queue
  // O que volta é mais ANTIGO do que o que entrou na fila enquanto a análise
  // rodava, então volta na frente — e os mesmos tetos continuam valendo.
  return capped(
    [...taken.texts, ...(queue?.texts ?? [])],
    [...taken.calls, ...(queue?.calls ?? [])],
    newestReply(queue?.reply, taken.reply),
    joinLogs(taken.turns, queue?.turns)
  )
}

/** O conteúdo do próprio turno como entrada de fila. O texto vazio do turno
 *  sintético (flush do cooldown, retentativa, `dispose`) não é pedido nenhum:
 *  deixá-lo entrar acumularia uma entrada vazia a cada falha seguida. */
function ownEntry(turn: PoTurnSnapshot): PoDeferred {
  const log = turnLog(turn)
  return {
    texts: turn.userText.trim() ? [turn.userText] : [],
    calls: [...turn.calls],
    reply: turn.reply ?? null,
    turns: log ? [log] : []
  }
}

/**
 * Devolve à fila o que uma análise que JÁ tinha retirado a fila não auditou.
 *
 * O que volta não pode ser só `taken`: ele é o acumulado de ANTES desta análise
 * começar, mas o `turn` que a disparou (o pedido e as ações que a fizeram rodar
 * agora, fora do cooldown) também nunca passou pelo PO se ela não chegar ao fim.
 * Uma versão anterior só devolvia quando havia acumulado prévio, e uma análise
 * que falhasse SEM ele (`taken` null — o caso mais comum: a primeira tentativa
 * de um turno isolado) não devolvia nada: a evidência daquele turno, inclusive a
 * tarefa que acabou de terminar, desaparecia para sempre. Juntar os dois aqui,
 * na ordem cronológica certa (o que já estava esperando primeiro, o turno de
 * agora depois), é o que faz `restoreDeferred` (que só soma ao que se acumulou
 * DURANTE a análise) devolver o turno inteiro.
 */
export function restoreTaken(queue: PoDeferred | null, taken: PoDeferred | null, turn: PoTurnSnapshot): PoDeferred | null {
  const own = ownEntry(turn)
  return restoreDeferred(queue, {
    texts: [...(taken?.texts ?? []), ...own.texts],
    calls: [...(taken?.calls ?? []), ...own.calls],
    reply: newestReply(own.reply, taken?.reply),
    turns: joinLogs(taken?.turns, own.turns)
  })
}

/**
 * Devolve à fila o turno de uma análise que saiu ANTES de retirar a fila
 * (quadro indisponível, sem identidade de projeto).
 *
 * Aqui a fila nunca saiu do lugar: o acumulado antigo continua nela, e o turno
 * de agora é MAIS NOVO do que ele — vai para o FIM, exatamente onde a mescla o
 * teria posto se a análise tivesse seguido. Tratar este caso como o de
 * `restoreTaken` punha o turno de agora NA FRENTE do acumulado antigo, fora da
 * ordem cronológica — e com a retentativa este caminho deixa de ser raro.
 */
export function requeueTurn(queue: PoDeferred | null, turn: PoTurnSnapshot): PoDeferred | null {
  const own = ownEntry(turn)
  if (own.texts.length === 0 && own.calls.length === 0 && !own.turns?.length) return queue
  return capped(
    [...(queue?.texts ?? []), ...own.texts],
    [...(queue?.calls ?? []), ...own.calls],
    newestReply(own.reply, queue?.reply),
    joinLogs(queue?.turns, own.turns)
  )
}
