/**
 * O que a linha ao vivo diz quando só um subagente trabalha (o agente principal já
 * respondeu ou espera por ele): "Crítico: rodando npm test…", com a tarefa ao lado.
 */
import type { AgentTrack, TrackMap } from '../agentTracks'
import { summarizeActivity } from '../central/activitySummary'
import { roleFromSubagentType } from '../crew'
import { maskedText } from '../office3d/codeScreen/contextView'
import { ROLE_LABEL } from '../remote/remoteSubagents'

export interface LiveSubagent {
  label: string
  /** O resumo do SDK ou, sem ele, a tarefa recebida. */
  detail: string
  /** Início da ferramenta em andamento; null entre uma e outra. */
  since: number | null
}

const lastAt = (t: AgentTrack): number => t.steps[t.steps.length - 1]?.startedAt ?? t.startedAt

/** O subagente rodando que agiu por último, ou null sem nenhum. */
export function liveSubagent(tracks: TrackMap | undefined): LiveSubagent | null {
  const running = Object.values(tracks ?? {}).filter((t) => t.status === 'running')
  if (running.length === 0) return null
  const track = running.reduce((a, b) => (lastAt(b) > lastAt(a) ? b : a))
  const name = ROLE_LABEL[roleFromSubagentType(track.subagentType)] ?? (track.subagentType || 'Subagente')
  const step = track.steps.filter((s) => s.endedAt === undefined).pop()
  const now = step ? summarizeActivity([{ name: step.name, input: step.input, result: null }], { running: true }).now : null
  const prefix = `${track.subagentType}: `
  const task = track.label.startsWith(prefix) ? track.label.slice(prefix.length) : track.label
  return { label: `${name}: ${now || 'trabalhando…'}`, detail: maskedText(track.task?.summary?.trim() || task), since: step?.startedAt ?? null }
}
