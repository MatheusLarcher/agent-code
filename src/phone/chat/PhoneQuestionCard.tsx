/**
 * O cartão de pergunta no chat do celular — o MESMO do PC (QuestionCard), com a
 * resposta indo pela ponte (`/api/permission-respond`). Aceita resposta enquanto
 * aberto: a pergunta livre sempre; a que trava, enquanto o agente espera (turno vivo).
 * O "Ouvir" é a voz do PC; ditar o "Outro…" fica com o teclado do celular.
 */
import type { PermissionResponse, QuestionCardEvent } from '@shared/ipc'
import { QuestionCard } from '@renderer/ui/QuestionCard'
import { client, toast } from '../app/runtime'
import { errorText, statusOf } from '../core/net'
import { useStore } from '../core/store'
import { toggleSpeak, tts } from '../voice/tts'

export function PhoneQuestionCard({ m }: { m: QuestionCardEvent }): JSX.Element {
  const convId = useStore(client.store, (s) => s.convId)
  const busy = useStore(client.store, (s) => !!s.conversations.find((c) => c.id === s.convId)?.busy)
  const voiceReady = useStore(client.store, (s) => s.voiceReady)
  const speakingId = useStore(tts, (s) => s.speakingId)
  const live = !!convId && m.estado === 'aberta' && (m.livre === true || busy)
  const respond = (res: Omit<PermissionResponse, 'id'>): Promise<unknown> =>
    client.permissionRespond(convId ?? '', { id: m.id, ...res }).catch((err) => {
      if (statusOf(err) === 409) return // respondido no PC primeiro
      toast('Não foi possível responder: ' + errorText(err))
      throw err
    })
  return (
    <QuestionCard
      card={m}
      live={live}
      onAnswer={(answers) => respond({ behavior: 'allow', always: false, answers })}
      onCancel={() => respond({ behavior: 'deny', always: false })}
      tts={voiceReady ? { speakingId, onToggleSpeak: toggleSpeak } : null}
    />
  )
}
