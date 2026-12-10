/**
 * O "Parar tarefa" do aviso de tarefa em segundo plano sem progresso
 * (FundoAlertaNote): acha a conversa dona do aviso, pede ao main para parar SÓ
 * aquela tarefa (o turno e o resto seguem) e grava no aviso que foi parada.
 */
import { useCallback, useRef, type MutableRefObject } from 'react'
import type { FundoAlerta, PararFundo } from './components/FundoAlertaNote'
import type { Conversation } from './types'

export interface FundoAlertaDeps {
  convsRef: MutableRefObject<Conversation[]>
  patchConv: (cid: string, fn: (c: Conversation) => Conversation) => void
  notify: (kind: 'sucesso' | 'erro', text: string) => void
  stopTask: (convId: string, taskId: string) => Promise<boolean>
}

export const FUNDO_PARAR_FALHOU = 'Não deu para parar: a tarefa já tinha terminado ou a sessão do agente acabou.'

export async function pararFundo(d: FundoAlertaDeps, alerta: FundoAlerta): Promise<boolean> {
  const conv = d.convsRef.current.find((c) => c.messages.some((m) => m.kind === 'fundo-alerta' && m.id === alerta.id))
  const ok = conv ? await d.stopTask(conv.id, alerta.taskId).catch(() => false) : false
  if (!conv || !ok) {
    d.notify('erro', FUNDO_PARAR_FALHOU)
    return false
  }
  d.patchConv(conv.id, (c) => ({
    ...c,
    messages: c.messages.map((m) => (m.kind === 'fundo-alerta' && m.id === alerta.id ? { ...m, parada: true } : m))
  }))
  d.notify('sucesso', 'Tarefa em segundo plano parada.')
  return true
}

export function useFundoAlerta(deps: FundoAlertaDeps): PararFundo {
  const depsRef = useRef(deps)
  depsRef.current = deps
  return useCallback<PararFundo>((alerta) => pararFundo(depsRef.current, alerta), [])
}
