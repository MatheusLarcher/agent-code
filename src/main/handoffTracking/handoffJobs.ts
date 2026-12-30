import { isEnvioSent, isStallMotivo, type HandoffEnvio } from '../../shared/handoffTracking'
import { forgetResume, noteResume } from './handoffResumes'
import type { BoardItem } from '../../shared/ipc'
import type { HandoffEntregaPatch, HandoffEnvioPatch, HandoffRepository } from '../persistence/types'
import {
  entregaActiveMs,
  estimatePatch,
  findEntrega,
  type EntregaEstimateOutcome,
  type EntregaEstimateRequest,
  type EntregaTimeOutcome
} from './entregaEstimate'
import * as deadline from './handoffDeadline'
import { envioEtapasForPo, orphanEtapas, type OrphanEtapa, type PoEnvioEtapa } from './handoffOrphans'
import { projectCards, syncEnvio } from './handoffReconcile'
import * as rules from './handoffRules'
import type { ConvState, SeenSend, TurnEnd } from './handoffState'

/**
 * Os jobs do acompanhamento: o que lê e grava no banco. Rodam SEMPRE na fila
 * da conversa (HandoffTracker.exclusive) — nunca dois ao mesmo tempo na mesma
 * conversa —, então cada um relê os envios e decide sobre a leitura fresca. As
 * decisões são de handoffRules.ts; aqui só a ordem de leitura e escrita.
 */

/** O que o acompanhamento lê do Quadro (o BoardService real cumpre). */
export interface HandoffBoard {
  list(cwd: string, options: { conversationId?: string; includeDismissed?: boolean }): Promise<BoardItem[] | null>
  /** A identidade atual da pasta (com cache); `''` com ela fora do ar. */
  projectId(cwd: string): Promise<string>
  /** Fechamento do turno (espera o PO até o teto dele). */
  turnClosed(convId: string): Promise<void>
}

export interface HandoffJobContext {
  repo(): HandoffRepository | null
  board: HandoffBoard
  now(): number
  poEnabled(): boolean
  /** Avisa a tela (handoff:changed). */
  changed(convId: string): void
  state(convId: string): ConvState | undefined
  stallMs: number
  /** Os envios da pasta acompanham a identidade dela (handoffAdoption.ts); `true` = mudou algo. */
  adopt(repo: HandoffRepository, cwd: string): Promise<boolean>
  /** O log do tracker — para as leituras que nunca lançam (`orphanEtapas`). */
  warn?(where: string, err: unknown): void
}

export interface HandoffCorrection {
  entregaId: string
  acao: rules.HandoffCorrecao
  motivo?: string
}

function iso(ms: number): string {
  return new Date(ms).toISOString()
}

export class HandoffJobs {
  constructor(private readonly ctx: HandoffJobContext) {}

  /** O envio corrente; com `unflushedMs`, já com o tempo ativo ainda não gravado
   *  distribuído como a próxima gravação o distribuiria (o prazo em tempo real). */
  async currentEnvio(convId: string, unflushedMs = 0): Promise<HandoffEnvio | null> {
    const repo = this.ctx.repo()
    const current = repo ? rules.currentEnvio(await this.load(repo, convId)) : null
    if (!current || unflushedMs <= 0) return current
    return deadline.withTimeAdded(current, rules.timeDistribution(current, unflushedMs, this.ctx.state(convId)?.cardInProgress ?? new Set()))
  }

  /**
   * Para o PO no fechamento: as entregas abertas do envio corrente sem cartão
   * no Quadro do projeto (handoffOrphans.ts). Só LÊ, e FORA da fila de propósito:
   * o fim de turno, na fila, espera o PO — e o PO espera esta leitura. Nunca
   * lança: falha (sem banco, Quadro indisponível) é lista vazia.
   */
  async orphanEtapas(convId: string): Promise<OrphanEtapa[]> {
    try {
      const current = await this.currentEnvio(convId)
      const cards = current ? await this.projectCards(convId, current) : null
      return current && cards ? orphanEtapas(current, cards) : []
    } catch (err) {
      this.ctx.warn?.('orphanEtapas', err)
      return []
    }
  }

  /**
   * Para o PO no fechamento: o PLACAR do envio corrente — toda etapa, com o
   * cartão que fala por ela e o aceite da seção dela (handoffOrphans.ts). Como
   * `orphanEtapas`: só lê, fora da fila, e nunca lança — falha é lista vazia.
   */
  async envioEtapas(convId: string): Promise<PoEnvioEtapa[]> {
    try {
      const current = await this.currentEnvio(convId)
      const cards = current ? await this.projectCards(convId, current) : null
      return current && cards ? envioEtapasForPo(current, cards) : []
    } catch (err) {
      this.ctx.warn?.('envioEtapas', err)
      return []
    }
  }

  async turnStart(convId: string, at: number): Promise<void> {
    const repo = this.ctx.repo()
    if (!repo) return
    const current = rules.currentEnvio(await this.load(repo, convId))
    if (!current) return
    const pending = (this.ctx.state(convId)?.pending.size ?? 0) > 0
    await this.writeEnvio(repo, convId, current, rules.turnStartPatch(current, iso(at), pending))
  }

  /** `end.stopped`: o turno foi parado — o envio que não concluiu fica parado (com
   *  `end.motivo`). `end.cut`: o Scrum Master cortou o turno para cobrar — o envio
   *  segue em execução (incompleto sem erro, a fila mandaria o próximo). */
  async result(convId: string, at: number, turnError: string | null, end: Partial<TurnEnd> = {}): Promise<void> {
    // O fechamento de turno do Quadro (que já espera o PO) vem antes: é depois
    // dele que o cartão diz o que ficou feito.
    await this.ctx.board.turnClosed(convId)
    const repo = this.ctx.repo()
    if (!repo) return
    let current = rules.currentEnvio(await this.load(repo, convId))
    if (!current) return
    const cards = (await this.projectCards(convId, current)) ?? []
    // Só o envio corrente: os outros da conversa o reconciliador acompanha.
    if (current.status !== 'concluida') {
      const synced = await syncEnvio(repo, current, cards, this.sync())
      current = synced.envio
      if (synced.wrote) this.ctx.changed(convId)
    }
    const s = this.ctx.state(convId)
    if (s) s.cardInProgress = new Set(rules.entregasWithCardInProgress(current, cards))
    if (current.status === 'concluida' || end.cut) return
    const outcome = rules.turnEndOutcome(current, cards, { now: iso(at), turnError })
    for (const { id, patch } of outcome.entregas) await repo.updateHandoffEntrega(id, patch)
    const motivo = end.motivo ?? rules.STOP_MOTIVO
    const envio: HandoffEnvioPatch =
      end.stopped && outcome.envio.status !== 'concluida' ? { ...outcome.envio, status: 'parada', motivo } : outcome.envio
    await this.writeEnvio(repo, convId, current, envio)
  }

  async error(convId: string, text: string, recoverable: boolean, end: Partial<TurnEnd> = {}): Promise<void> {
    const repo = this.ctx.repo()
    if (!repo) return
    const current = rules.currentEnvio(await this.load(repo, convId))
    if (!current) return
    // O que o app retoma sozinho não é falha: o status fica (só sai de
    // "aguardando você", porque as pendências morreram com o turno). O rabo
    // `error` de um turno parado (Stop não é erro) ou cortado pelo Scrum Master também não.
    const patch = end.stopped
      ? rules.stopPatch(current, end.motivo)
      : recoverable || end.cut
        ? rules.permissionPatch(current, false)
        : rules.errorPatch(current, text)
    await this.writeEnvio(repo, convId, current, patch)
  }

  /** A sessão morreu com o turno aberto (sem `result`/`error`): o envio corrente para
   *  por inatividade (ou pelo Stop, se o usuário parou) — handoffRules.sessionEndedPatch. */
  async sessionEnded(convId: string, stoppedByUser: boolean, motivo: string | null = null): Promise<void> {
    const repo = this.ctx.repo()
    if (!repo) return
    const current = rules.currentEnvio(await this.load(repo, convId))
    if (!current) return
    await this.writeEnvio(repo, convId, current, rules.sessionEndedPatch(current, stoppedByUser, motivo))
  }

  /** O despacho do renderer falhou depois de `dispatched`: o envio volta à fila
   *  (handoffRules.undispatchPatch). `false` quando já não cabe: outro estado, ou o
   *  prompt chegou a rodar — turno aberto, turn-start visto depois da marca ou
   *  `iniciadoEm` posterior a ela no banco (handoffRules.turnStartedAfterDispatch). */
  async undispatched(convId: string, envioId: string): Promise<boolean> {
    const repo = this.ctx.repo()
    const s = this.ctx.state(convId)
    if (!repo || s?.turnRunning) return false
    const envio = (await this.load(repo, convId)).find((e) => e.id === envioId)
    const patch = envio ? rules.undispatchPatch(envio) : null
    if (!envio || !patch) return false
    const started = rules.turnStartedAfterDispatch(envio, {
      turnRunning: false,
      turnStartedAt: s?.turnStartedAt ?? null,
      dispatchedAt: s?.dispatched?.envioId === envioId ? s.dispatched.at : null
    })
    if (started) return false
    if (patch.status === 'parada') forgetResume(envio.id)
    if (s?.dispatched?.envioId === envioId) s.dispatched = null
    await this.writeEnvio(repo, convId, envio, patch)
    return true
  }

  /** A conversa foi apagada: os envios dela que não concluíram param com o motivo
   *  (handoffRules.deletedConversationPatch) — o plano sai da fila do projeto. */
  async conversationDeleted(convId: string): Promise<void> {
    const repo = this.ctx.repo()
    if (!repo) return
    let wrote = false
    for (const envio of await this.load(repo, convId)) {
      const patch = rules.deletedConversationPatch(envio)
      if (!patch) continue
      await repo.updateHandoffEnvio(envio.id, patch)
      wrote = true
    }
    if (wrote) this.ctx.changed(convId)
  }

  /** O Stop pegou o prompt antes de o turno começar (não vem `result`): o envio fica parado. */
  async stopped(convId: string, motivo: string | null = null): Promise<void> {
    const repo = this.ctx.repo()
    if (!repo || this.ctx.state(convId)?.turnRunning) return
    const current = rules.currentEnvio(await this.load(repo, convId))
    if (!current || current.status !== 'enviado') return
    await this.writeEnvio(repo, convId, current, rules.stopPatch(current, motivo))
  }

  /** Pergunta aberta ↔ rodando, pelo estado de AGORA (o job pode ter esperado). */
  async permission(convId: string): Promise<void> {
    const repo = this.ctx.repo()
    if (!repo) return
    const current = rules.currentEnvio(await this.load(repo, convId))
    if (!current) return
    const pending = (this.ctx.state(convId)?.pending.size ?? 0) > 0
    await this.writeEnvio(repo, convId, current, rules.permissionPatch(current, pending))
  }

  /**
   * Casa textos vistos no agent:send com os envios que esperam na fila.
   * `only` (o agent:send): só aquele texto, e o turno dele ainda vai começar —
   * o turn-start entra na fila DEPOIS deste job. `null` (o registro chegou):
   * todo texto ainda não casado, e o turno dele pode já estar rodando.
   */
  async matchSent(convId: string, only: SeenSend | null): Promise<void> {
    const s = this.ctx.state(convId)
    const repo = this.ctx.repo()
    const candidates = only ? [only] : (s?.seen ?? [])
    if (!s || !repo || !candidates.some((seen) => !seen.used)) return
    let envios = await this.load(repo, convId)
    const oldest = this.ctx.now() - this.ctx.stallMs
    let wrote = false
    for (const seen of candidates) {
      if (seen.used || seen.at < oldest) continue
      const envio = rules.envioForHash(envios, seen.hash)
      if (!envio) continue
      seen.used = true
      const patch: HandoffEnvioPatch = { status: 'enviado', enviadoEm: iso(seen.at), motivo: null }
      // Registro atrasado: o turno do prompt já pode estar rodando.
      if (!only && s.turnRunning) {
        patch.status = s.pending.size > 0 ? 'aguardando_voce' : 'em_execucao'
        patch.iniciadoEm = iso(s.turnStartedAt ?? seen.at)
      }
      const updated = await repo.updateHandoffEnvio(envio.id, patch)
      envios = envios.map((e) => (e.id === updated.id ? updated : e))
      wrote = true
    }
    if (!wrote) return
    this.ctx.changed(convId)
    if (s.carryMs > 0) await this.addTime(convId, 0, envios)
  }

  /**
   * O despachante da fila do quadro vai mandar ESTE envio: sai da fila pelo id,
   * não pelo texto (o prompt pode ter sido editado na fila). `false` quando ele
   * já tinha saído — outra checagem chegou antes, e quem chegou depois não manda.
   */
  async dispatched(convId: string, envioId: string, at: number): Promise<boolean> {
    const repo = this.ctx.repo()
    if (!repo) return false
    const envio = (await this.load(repo, convId)).find((e) => e.id === envioId)
    if (!envio) return false
    // A RETOMADA (handoffQueue.decideQueue): o mesmo envio, parado por
    // inatividade, sai de novo — sem envio novo no banco; volta a `enviado`
    // e o `enviadoEm` original fica (o tempo do envio é um só).
    if (isEnvioSent(envio)) {
      if (envio.status !== 'parada' || !isStallMotivo(envio.motivo)) return false
      await repo.updateHandoffEnvio(envio.id, { status: 'enviado', motivo: null })
      noteResume(envio.id)
    } else {
      await repo.updateHandoffEnvio(envio.id, { status: 'enviado', enviadoEm: iso(at), motivo: null })
    }
    // A marca em memória: desfazer (undispatched) compara o próximo turn-start com ela.
    const s = this.ctx.state(convId)
    if (s) s.dispatched = { envioId: envio.id, at }
    this.ctx.changed(convId)
    return true
  }

  /** `entrega_estimar` (ver HandoffTracker.estimateEntrega). */
  async estimate(convId: string, req: EntregaEstimateRequest): Promise<EntregaEstimateOutcome> {
    const repo = this.ctx.repo()
    if (!repo) return { ok: false, reason: 'sem_banco' }
    const found = findEntrega(rules.currentEnvio(await repo.listHandoffEnvios({ conversationId: convId })), req.etapa)
    if (!found.ok) return found
    const before = found.entrega
    const anterior = before.estimativaAgente === null ? null : { minutos: before.estimativaAgente, motivo: before.estimativaAgenteMotivo }
    const envio = await repo.updateHandoffEntrega(before.id, estimatePatch(req, iso(this.ctx.now())))
    this.ctx.changed(convId)
    return { ok: true, envio, entrega: envio.entregas.find((e) => e.id === before.id) ?? before, anterior }
  }

  /** `entrega_tempo` (ver HandoffTracker.entregaTime): `unflushedMs` lido na vez do job. */
  async entregaTime(convId: string, etapa: string | null, unflushedMs: () => number): Promise<EntregaTimeOutcome> {
    const repo = this.ctx.repo()
    if (!repo) return { ok: false, reason: 'sem_banco' }
    const found = findEntrega(rules.currentEnvio(await repo.listHandoffEnvios({ conversationId: convId })), etapa)
    if (!found.ok) return found
    return { ...found, ...entregaActiveMs(found.envio, found.entrega, unflushedMs()) }
  }

  /** Grava `ms` de tempo ativo (+ o que esperava um envio corrente). */
  async addTime(convId: string, ms: number, loaded?: readonly HandoffEnvio[]): Promise<void> {
    const s = this.ctx.state(convId)
    if (!s || ms + s.carryMs <= 0) return
    const repo = this.ctx.repo()
    if (!repo) return
    const total = ms + s.carryMs
    const current = rules.currentEnvio(loaded ?? (await this.load(repo, convId)))
    if (!current) {
      // Registro atrasado: o turno do 1º prompt pode começar antes de o envio
      // existir. O tempo espera por ele em vez de se perder.
      s.carryMs = total
      return
    }
    s.carryMs = 0
    const add = rules.timeDistribution(current, total, s.cardInProgress)
    if (!add) return
    await repo.addHandoffTime(add)
    try {
      // O prazo: o envio lido + a fatia que acabou de entrar, sem reler o banco.
      await this.writeDeadline(repo, current.id, deadline.lateMarks(deadline.withTimeAdded(current, add)), null)
    } catch {
      // Engolida de propósito: quem chama encadeia o fim do turno depois desta
      // gravação, e a marca de atraso não pode impedi-lo. Ela se refaz sozinha na
      // próxima gravação de tempo (lateMarks recalcula a partir do envio lido).
    } finally {
      this.ctx.changed(convId)
    }
  }

  /**
   * O aviso de prazo ao agente (hook PostToolUse): decide sobre o envio corrente
   * lido AGORA mais o tempo ativo ainda não gravado (`unflushedMs`, distribuído
   * como a próxima gravação o distribuiria) e grava o marco ANTES de devolver o
   * texto — uma vez por marco. A marca de atraso vai na mesma passada, para o
   * toast do usuário sair junto. Guarda em `noticeAt` até quando não há o que
   * reler.
   */
  async deadlineNotice(convId: string, unflushedMs: number, followUp: deadline.DeadlineFollowUp = 'nenhum'): Promise<string | null> {
    const s = this.ctx.state(convId)
    const repo = this.ctx.repo()
    if (!s || !repo) return null
    const loaded = rules.currentEnvio(await this.load(repo, convId))
    const at = this.ctx.now()
    if (!loaded) {
      s.noticeAt = Infinity
      return null
    }
    const envio = deadline.withTimeAdded(loaded, rules.timeDistribution(loaded, unflushedMs, s.cardInProgress))
    const notice = deadline.deadlineNoticeFor(envio, iso(at), followUp)
    if (await this.writeDeadline(repo, envio.id, deadline.lateMarks(envio), notice)) this.ctx.changed(convId)
    // Depois da escrita: o `changed` dela zera o `noticeAt`.
    const next = deadline.msToNextMark(deadline.withNotice(envio, notice))
    s.noticeAt = next === null ? Infinity : at + next
    return notice?.text ?? null
  }

  /** Marca `parada` o que passou do limite sem turno, contado desde a última
   *  atividade REAL da CONVERSA — a vista neste processo e a escrita mais recente
   *  em qualquer envio dela. Nada antes de `notBefore` (a carência depois do boot:
   *  a recuperação do turno precisa de tempo para subir), mas o boot em si não
   *  conta como atividade. Devolve os envios que marcou (a varredura agenda o
   *  reconciliador deles). */
  async markStalled(convId: string, notBefore: number): Promise<HandoffEnvio[]> {
    const s = this.ctx.state(convId)
    const repo = this.ctx.repo()
    if (!s || !repo || s.turnRunning || s.pending.size > 0 || this.ctx.now() < notBefore) return []
    const envios = await this.load(repo, convId)
    // A mesma fonte de atividade da fila do projeto (handoffActivity.lastActivityMs).
    const lastActivityMs = rules.lastActivityMs(s.lastActivity, envios)
    const stall = { turnRunning: false, pending: false, lastActivityMs, now: this.ctx.now(), limitMs: this.ctx.stallMs }
    const stalled: HandoffEnvio[] = []
    let open = 0
    for (const envio of envios) {
      const motivo = rules.stallReason(envio, stall)
      if (motivo) {
        stalled.push(await repo.updateHandoffEnvio(envio.id, { status: 'parada', motivo }))
      } else if (rules.isStallable(envio.status)) {
        open++
      }
    }
    if (stalled.length > 0) this.ctx.changed(convId)
    // Nada que possa parar: só volta a olhar quando houver atividade nova.
    if (open === 0) s.dormantAt = s.lastActivity
    return stalled
  }

  /** A correção do usuário (a entrega já leva a marca `corrigido_por`). */
  async correct(convId: string, envioId: string, req: HandoffCorrection, at: string): Promise<HandoffEnvio> {
    const repo = this.ctx.repo()
    if (!repo) throw new Error('O banco está indisponível agora.')
    const [envio] = await repo.listHandoffEnvios({ ids: [envioId] })
    const entrega = envio?.entregas.find((e) => e.id === req.entregaId)
    if (!envio || !entrega) throw new Error('Entrega não encontrada.')
    let updated = await repo.updateHandoffEntrega(entrega.id, rules.correctionPatch(entrega, req.acao, req.motivo, at))
    const cards = (await this.projectCards(convId, updated)) ?? []
    const patch = rules.envioAfterCorrection(updated, req.acao, cards, at)
    if (patch) updated = await repo.updateHandoffEnvio(updated.id, patch)
    this.ctx.changed(convId)
    return updated
  }

  private sync(): { now: string; poEnabled: boolean } {
    return { now: iso(this.ctx.now()), poEnabled: this.ctx.poEnabled() }
  }

  private async load(repo: HandoffRepository, convId: string): Promise<HandoffEnvio[]> {
    let envios = await repo.listHandoffEnvios({ conversationId: convId })
    for (const cwd of new Set(envios.map((e) => e.projectCwd))) {
      if (await this.ctx.adopt(repo, cwd)) envios = await repo.listHandoffEnvios({ conversationId: convId })
    }
    const s = this.ctx.state(convId)
    if (s && !s.projectId && envios[0]) s.projectId = envios[0].projectId
    return envios
  }

  /** Os cartões do PROJETO do envio (a pasta da sessão primeiro); `null` = Quadro indisponível. */
  private projectCards(convId: string, envio: HandoffEnvio): Promise<BoardItem[] | null> {
    return projectCards(this.ctx.board, envio.projectId, [this.ctx.state(convId)?.cwd ?? '', envio.projectCwd])
  }

  /**
   * Grava o prazo (marcas de atraso e o marco do aviso). O envio primeiro e a
   * entrega do aviso por ÚLTIMO: se algo falhar antes, o marco não fica gravado
   * e o aviso volta na próxima ferramenta — nunca é dado como enviado sem ter
   * saído. Devolve se gravou algo.
   */
  private async writeDeadline(
    repo: HandoffRepository,
    envioId: string,
    marks: deadline.LateMarks,
    notice: deadline.DeadlineNotice | null
  ): Promise<boolean> {
    const patches = new Map<string, HandoffEntregaPatch>()
    for (const { id, patch } of marks.entregas) patches.set(id, patch)
    if (notice) {
      const merged = { ...patches.get(notice.entregaId), ...notice.patch }
      patches.delete(notice.entregaId)
      patches.set(notice.entregaId, merged)
    }
    if (marks.envio) await repo.updateHandoffEnvio(envioId, marks.envio)
    for (const [id, patch] of patches) await repo.updateHandoffEntrega(id, patch)
    return marks.envio !== null || patches.size > 0
  }

  private async writeEnvio(
    repo: HandoffRepository,
    convId: string,
    envio: HandoffEnvio,
    patch: HandoffEnvioPatch | null
  ): Promise<void> {
    if (!patch) return
    await repo.updateHandoffEnvio(envio.id, patch)
    this.ctx.changed(convId)
  }
}
