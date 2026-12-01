/**
 * Trabalho em segundo plano, lado da tela: o vigia do main (fundo/) acorda uma
 * conversa (`fundo:retomar`) quando o trabalho que o agente deixou rodando parou,
 * travou ou terminou. O texto entra pelo MESMO `dispatch` do composer — fila de
 * espera se a conversa estiver ocupada, sessão subida se preciso.
 *
 * Só conversa que já existe: carregada na tela ou lida do banco. Nunca cria uma
 * nova, e a Central (que só encaminha) não recebe.
 */
import { useEffect, useRef, type MutableRefObject } from 'react'
import type { FundoRetomarMsg } from '@shared/ipc'
import { isCentralConversation } from '@shared/central'
import type { Conversation } from './types'
import { loadConversationsByIds } from './storage'

export interface FundoRetomadaDeps {
  convsRef: MutableRefObject<Conversation[]>
  /** Põe na tela uma conversa lida do banco (ainda não carregada). */
  addLoaded: (conv: Conversation) => void
  /** O dispatch do composer com o texto do aviso. */
  dispatch: (conv: Conversation, texto: string) => Promise<void> | void
}

async function findConversation(d: FundoRetomadaDeps, convId: string): Promise<Conversation | null> {
  const known = d.convsRef.current.find((c) => c.id === convId)
  if (known) return known
  const [loaded] = await loadConversationsByIds([convId]).catch(() => [] as Conversation[])
  if (!loaded) return null
  if (!d.convsRef.current.some((c) => c.id === loaded.id)) {
    d.addLoaded(loaded)
    // O estado só chega a convsRef no próximo render; o dispatch logo abaixo precisa achá-la já.
    d.convsRef.current = [loaded, ...d.convsRef.current]
  }
  return d.convsRef.current.find((c) => c.id === loaded.id) ?? loaded
}

/** Entrega o aviso na conversa. Devolve se entregou (false = ignorado). */
export async function handleFundoRetomar(d: FundoRetomadaDeps, msg: FundoRetomarMsg): Promise<boolean> {
  if (!msg || typeof msg.convId !== 'string' || typeof msg.texto !== 'string' || !msg.texto.trim()) return false
  const conv = await findConversation(d, msg.convId)
  if (!conv) {
    console.warn('[fundo] conversa não encontrada; aviso ignorado:', msg.convId)
    return false
  }
  if (isCentralConversation(conv)) {
    console.warn('[fundo] a Central não recebe retomada; aviso ignorado:', msg.convId)
    return false
  }
  await d.dispatch(conv, msg.texto)
  return true
}

export function useFundoRetomada(deps: FundoRetomadaDeps): void {
  // O ouvinte assina uma vez; as dependências (recriadas a cada render) vêm pela ref.
  const depsRef = useRef(deps)
  depsRef.current = deps
  useEffect(
    () =>
      window.api.onFundoRetomar?.((msg) => {
        void handleFundoRetomar(depsRef.current, msg).catch((error) => console.warn('[fundo] retomada falhou:', error))
      }),
    []
  )
}
