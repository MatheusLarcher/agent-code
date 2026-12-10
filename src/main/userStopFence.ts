/**
 * O Stop do usuário para TUDO da conversa, não só o turno principal.
 *
 * Duas coisas faziam o trabalho seguir depois do Stop:
 * - a fila durável de entrada (agent_input_queue): o Stop termina o turno com
 *   `result` de erro (`error_during_execution`) e a fila tratava isso como falha
 *   — devolvia a mensagem para `pending` e a reenviava. O agente recomeçava a
 *   tarefa e chamava o próximo subagente. A mensagem parada agora sai da fila.
 * - subagentes e tarefas de fundo: o `interrupt()` do CLI já os encerra, mas o
 *   Stop também os pede ao `stopTask`, um por um, por segurança.
 */
/**
 * Mensagens paradas ANTES de chegar ao CLI (Stop logo depois do Enter): o Stop
 * chega com o uuid dela enquanto o main ainda a prepara (agent:send, preparo do
 * `send()`). Sem a marca ela saía depois do Stop e o agente respondia. Por
 * conversa + uuid, com hora: a marca de uma mensagem que já tinha saído nunca é
 * lida e expira sozinha.
 */
const stoppedSends = new Map<string, number>()
const STOPPED_SEND_TTL_MS = 10 * 60_000

export function markSendStopped(convId: string, uuid: string, now = Date.now()): void {
  for (const [key, at] of stoppedSends) if (now - at > STOPPED_SEND_TTL_MS) stoppedSends.delete(key)
  stoppedSends.set(`${convId}\n${uuid}`, now)
}

/** `true` (uma vez) se o usuário parou esta mensagem antes de ela sair. */
export function takeSendStopped(convId: string, uuid: string | undefined): boolean {
  return !!uuid && stoppedSends.delete(`${convId}\n${uuid}`)
}

export class UserStopFence {
  /** Tarefas do ciclo `task_*` (subagentes, foreground ou não) ainda rodando. */
  private readonly tasks = new Set<string>()
  /** O último snapshot do `background_tasks_changed`. */
  private background = new Set<string>()
  /** Item da fila durável que o usuário parou: não volta para a fila. */
  private canceledInput: number | null = null

  /** Ciclo de uma tarefa (o fim dela tira da lista). */
  noteTask(taskId: string, running: boolean): void {
    if (running) this.tasks.add(taskId)
    else this.tasks.delete(taskId)
  }

  /** Snapshot completo das tarefas de background. */
  noteBackground(ids: readonly string[]): void {
    this.background = new Set(ids)
  }

  /** O Stop: as tarefas vivas, para o `stopTask`. */
  liveTasks(): string[] {
    return [...new Set([...this.tasks, ...this.background])]
  }

  /** O Stop pegou este item da fila durável em processamento (`reset`: desfaz a marca). */
  cancelInput(inputId: number | null, reset = false): void {
    if (reset) this.canceledInput = null
    else if (inputId !== null) this.canceledInput = inputId
  }

  /** O `result` deste item chegou: `true` = foi parado pelo usuário, sai da fila. */
  takeCanceledInput(inputId: number): boolean {
    if (this.canceledInput !== inputId) return false
    this.canceledInput = null
    return true
  }
}
