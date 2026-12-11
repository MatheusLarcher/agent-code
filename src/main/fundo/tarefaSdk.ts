import type { FundoStore } from './fundoStore'
import { PREFIXO_FUNDO, type TarefaSdk, type TrabalhoFundo } from './tipos'

/**
 * Tarefas que o CLI marca como segundo plano (subagente, shell…) entram sozinhas
 * no registro do vigia, sem depender de o agente chamar `fundo_registrar`. Elas
 * vivem só enquanto a sessão vive: o progresso vem dos `task_*` e dos passos do
 * subagente; o fim, do `task_notification`/SubagentStop ou do fim da sessão.
 *
 * O vigia (fundoMonitor) só AVISA, nunca para nada: conversa ociosa e tarefa sem
 * progresso por `ESPERA_SDK_MS` → acorda o agente; mais `ESPERA_SDK_MS` sem
 * mudança → avisa o usuário (com o botão Parar no chat); depois, nada até a
 * tarefa voltar a dar sinal (aí é outra parada).
 */
export const ESPERA_SDK_MS = 15 * 60_000
/** Progresso grava no arquivo no máximo uma vez por minuto (fora a volta de uma parada). */
const GRAVAR_PROGRESSO_MS = 60_000

/**
 * Só para teste (AGENT_CODE_DEV_FUNDO_ESPERA_MS): encurta as duas fases e o
 * intervalo do vigia. Valor inválido ou ausente = os prazos de verdade.
 */
export function esperaFundoDeTeste(valor: string | undefined): { esperaSdkMs?: number; intervaloMs?: number } {
  const ms = Number(valor)
  if (!valor || !Number.isFinite(ms) || ms < 5_000) return {}
  return { esperaSdkMs: ms, intervaloMs: Math.max(2_000, Math.round(ms / 4)) }
}

/** O pedaço do evento `agent-task` (agentTasks.ts, já validado) que interessa aqui. */
export interface EventoTarefa {
  taskId: string
  status: 'running' | 'completed' | 'failed' | 'stopped'
  backgrounded?: boolean
  toolUseId?: string
  /** Lançada por um subagente: a trilha dele. */
  parentToolUseId?: string
  taskType?: string
  subagentType?: string
  description?: string
  lastToolName?: string
  toolUses?: number
}

export const idTarefaSdk = (taskId: string): string => `sdk-${taskId}`

const FIM: Record<Exclude<EventoTarefa['status'], 'running'>, string> = {
  completed: 'a tarefa terminou',
  failed: 'a tarefa falhou',
  stopped: 'a tarefa foi parada'
}

export interface FundoAutomaticoDeps {
  store(): FundoStore | null
  convId: string
  cwd: string
  agora?(): number
}

/** Um por sessão: liga os eventos de tarefa da sessão ao registro do vigia. Nunca lança. */
export class FundoAutomatico {
  private readonly gravadoEm = new Map<string, number>()
  /** tool_use_id do Agent → task_id (os passos do subagente chegam por ele). */
  private readonly porTrilha = new Map<string, string>()

  constructor(private readonly deps: FundoAutomaticoDeps) {}

  private agora(): number {
    return this.deps.agora?.() ?? Date.now()
  }

  private daConversa(store: FundoStore, taskId: string): TrabalhoFundo | null {
    const t = store.obter(idTarefaSdk(taskId))
    return t && t.convId === this.deps.convId && t.sdk ? t : null
  }

  tarefa(ev: EventoTarefa): void {
    const store = this.deps.store()
    if (!store) return
    try {
      const atual = this.daConversa(store, ev.taskId)
      if (ev.status !== 'running') {
        if (atual?.estado === 'ativo') store.atualizar(atual.id, { estado: 'concluido', ultimoMotivo: FIM[ev.status] })
        this.esquecer(ev.taskId)
        return
      }
      if (!atual) {
        if (ev.backgrounded === true) this.registrar(store, ev)
        else if (ev.parentToolUseId && this.porTrilha.has(ev.parentToolUseId)) {
          // Neto de uma tarefa vigiada: o trabalho dele é sinal de vida dela (o vigia cobre a árvore).
          if (ev.toolUseId) this.porTrilha.set(ev.toolUseId, this.porTrilha.get(ev.parentToolUseId) as string)
          this.passo(ev.parentToolUseId)
        }
        return
      }
      if (atual.estado !== 'ativo') return
      // Voltou para o primeiro plano: o pai espera por ela e o vigia do turno cobre.
      if (ev.backgrounded === false) {
        store.atualizar(atual.id, { estado: 'concluido', ultimoMotivo: 'a tarefa voltou para o primeiro plano' })
        this.esquecer(ev.taskId)
        return
      }
      if (ev.toolUseId) this.porTrilha.set(ev.toolUseId, ev.taskId)
      this.progresso(store, atual, ev.lastToolName, ev.toolUses)
    } catch {
      // O registro é ajuda, não pode derrubar a sessão.
    }
  }

  /** Passo de um subagente (mensagem com `parent_tool_use_id`). */
  passo(parentToolUseId: string): void {
    const taskId = this.porTrilha.get(parentToolUseId)
    const store = this.deps.store()
    if (!taskId || !store) return
    try {
      const atual = this.daConversa(store, taskId)
      if (atual?.estado === 'ativo') this.progresso(store, atual)
    } catch {
      // idem
    }
  }

  /** A sessão acabou (fechada, reiniciada, morta): as tarefas dela acabaram junto. */
  encerrar(motivo: string): void {
    const store = this.deps.store()
    if (!store) return
    try {
      for (const t of store.listar()) {
        if (t.convId === this.deps.convId && t.sdk && t.estado === 'ativo') store.atualizar(t.id, { estado: 'cancelado', ultimoMotivo: motivo })
      }
    } catch {
      // idem
    }
    this.porTrilha.clear()
    this.gravadoEm.clear()
  }

  private registrar(store: FundoStore, ev: EventoTarefa): void {
    const titulo = (ev.description ?? ev.subagentType ?? ev.taskType ?? 'Tarefa em segundo plano').slice(0, 120)
    const t = store.registrar({
      id: idTarefaSdk(ev.taskId),
      convId: this.deps.convId,
      cwd: this.deps.cwd,
      titulo,
      objetivo: ev.description ?? titulo,
      retomar: 'Tarefa do próprio agente (registrada pelo app): veja a saída com TaskOutput e, se travou, pare com TaskStop.'
    })
    const agora = new Date(this.agora()).toISOString()
    const sdk: TarefaSdk = {
      taskId: ev.taskId,
      toolUseId: ev.toolUseId ?? null,
      tipo: ev.taskType ?? ev.subagentType ?? null,
      ultimoProgressoEm: agora,
      ultimaFerramenta: null,
      passos: null,
      fase: null,
      faseEm: null
    }
    store.atualizar(t.id, { sdk })
    if (ev.toolUseId) this.porTrilha.set(ev.toolUseId, ev.taskId)
    this.gravadoEm.set(ev.taskId, this.agora())
  }

  private progresso(store: FundoStore, t: TrabalhoFundo, ferramenta?: string, passos?: number): void {
    const sdk = t.sdk
    if (!sdk) return
    const agora = this.agora()
    // Fora de uma parada avisada, grava no máximo uma vez por minuto.
    if (sdk.fase === null && agora - (this.gravadoEm.get(sdk.taskId) ?? 0) < GRAVAR_PROGRESSO_MS) return
    this.gravadoEm.set(sdk.taskId, agora)
    store.atualizar(t.id, {
      sdk: {
        ...sdk,
        ultimoProgressoEm: new Date(agora).toISOString(),
        ultimaFerramenta: ferramenta ?? sdk.ultimaFerramenta,
        passos: passos ?? sdk.passos,
        fase: null,
        faseEm: null
      }
    })
  }

  private esquecer(taskId: string): void {
    this.gravadoEm.delete(taskId)
    for (const [trilha, id] of this.porTrilha) if (id === taskId) this.porTrilha.delete(trilha)
  }
}

export type AcaoSdk = 'nada' | 'acordar' | 'avisar' | 'rearmar'

/** O que o vigia faz agora com esta tarefa. Puro. */
export function avaliarSdk(s: TarefaSdk, agoraMs: number, esperaMs = ESPERA_SDK_MS): AcaoSdk {
  const progresso = Date.parse(s.ultimoProgressoEm)
  const fase = s.faseEm ? Date.parse(s.faseEm) : Number.NaN
  if (!Number.isFinite(progresso)) return 'nada'
  if (s.fase && Number.isFinite(fase) && progresso > fase) return 'rearmar'
  if (s.fase === null) return agoraMs - progresso >= esperaMs ? 'acordar' : 'nada'
  if (s.fase === 'acordado' && Number.isFinite(fase) && agoraMs - fase >= esperaMs) return 'avisar'
  return 'nada'
}

export function minutosSemProgresso(s: TarefaSdk, agoraMs: number): number {
  return Math.max(1, Math.round((agoraMs - Date.parse(s.ultimoProgressoEm)) / 60_000))
}

function quem(t: TrabalhoFundo): string {
  const sdk = t.sdk
  const tipo = sdk?.tipo ? `${sdk.tipo}, ` : ''
  return `"${t.titulo}" (${tipo}task_id ${sdk?.taskId ?? t.id})`
}

export function textoAcordarSdk(t: TrabalhoFundo, minutos: number): string {
  const sdk = t.sdk
  const ultima = sdk?.ultimaFerramenta ? `; última ferramenta: ${sdk.ultimaFerramenta}` : ''
  const passos = sdk?.passos ? `; ${sdk.passos} passos até agora` : ''
  return (
    `${PREFIXO_FUNDO}A tarefa em segundo plano ${quem(t)} está sem sinal de progresso há ${minutos} min${ultima}${passos}.\n` +
    'Confira o estado dela (TaskOutput com este task_id). Se travou ou entrou em laço, pare-a (TaskStop) e siga por outro caminho ou explique ao usuário. ' +
    'Se ainda está trabalhando, diga ao usuário o que ela faz e quanto falta. O Agent Code não para nada sozinho.'
  )
}

/** O aviso ao usuário (Windows, celular e o cartão com "Parar" no chat). */
export function alertaSdk(t: TrabalhoFundo, minutos: number): { titulo: string; mensagem: string } {
  return {
    titulo: 'Tarefa em segundo plano parada',
    mensagem: `"${t.titulo}" está sem progresso há ${minutos} min. O agente já foi avisado; se ela travou, você pode pará-la.`
  }
}
