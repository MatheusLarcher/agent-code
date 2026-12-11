/**
 * Uma mensagem do chat no celular: do usuário, resposta (Markdown do desktop), pensamento, avisos e ferramentas.
 * `resolveRef` (só o chat do Agent Manager, na aba Planos): os [[Nome]] de card saem na cor do tipo.
 */
import { memo, useEffect, useState } from 'react'
import { CardRefText, Markdown, type CardRefResolver } from '@renderer/components/Markdown'
import { client, toast } from '../app/runtime'

/** "Parar tarefa" do aviso de tarefa em segundo plano parada, pela ponte (só aquela tarefa). */
const pararFundoCelular: PararFundo = (alerta) =>
  client
    .stopTask(alerta.taskId)
    .catch(() => false)
    .then((ok) => {
      toast(ok ? 'Tarefa em segundo plano parada.' : FUNDO_PARAR_FALHOU, ok ? 'sucesso' : 'erro')
      return ok
    })
import { triggerDownload } from '../core/download'
import { basename, clipText, fmtBytes, fmtClock, fmtMsgTime, parseDownloads, readableMedia } from '../core/format'
import type { ChatMsg, UserMsg } from '../core/types'
import { Icon } from '../ui/icons'
import { IconBell } from '@renderer/components/Icons'
import '@renderer/components/tarefas/tarefas.css'
import { CENTRAL_QUOTE_MAX } from '../central/centralActions'
import type { CentralQuote } from '../central/centralStore'
import { Swipeable } from '../central/Swipeable'

/** Citação do modo resposta (arrastar a mensagem para a direita, como na Central). */
function quoteOf(id: string, who: string, text: string): CentralQuote | null {
  const t = text.trim()
  return t ? { id, who, text: clipText(t, CENTRAL_QUOTE_MAX) } : null
}
import { BlurText, isPlainText } from './motion'
import { ToolCard } from './ToolCard'
import { PlanSuggestCard } from './PlanSuggestCard'
import { PhoneQuestionCard } from './PhoneQuestionCard'
import { FundoAlertaCard, type PararFundo } from '@renderer/components/FundoAlertaNote'
import { FUNDO_PARAR_FALHOU } from '@renderer/useFundoAlerta'

/** Só o ícone de copiar; vira check por 1,5 s. */
function PhoneCopy({ text }: { text: string }): JSX.Element {
  const [done, setDone] = useState(false)
  const copy = (): void => {
    navigator.clipboard?.writeText(text).then(
      () => {
        setDone(true)
        setTimeout(() => setDone(false), 1500)
      },
      () => undefined
    )
  }
  return (
    <button type="button" className={`msg-copy${done ? ' done' : ''}`} onClick={copy} aria-label="Copiar texto">
      <Icon name={done ? 'check' : 'copy'} size={16} />
    </button>
  )
}

/** A sua mensagem: cartão escuro com borda e degradê quente (não mais o bloco laranja chapado). */
function UserBubble({ m, flash, resolveRef, fresh }: { m: UserMsg; flash: boolean; resolveRef?: CardRefResolver | null; fresh: boolean }): JSX.Element {
  const text = m.text ? readableMedia(m.text) : ''
  return (
    <div className={`msg-row user${fresh ? ' pop' : ''}`}>
      <Swipeable quote={quoteOf(m.id, 'Você', text)} className={`msg user${flash ? ' msg-highlight' : ''}`} data-mid={m.id}>
        {!!m.images?.length && (
          <div className="msg-imgs">
            {m.images.map((src, i) => (
              <img key={i} src={src} alt="" />
            ))}
          </div>
        )}
        {!!m.files?.length && (
          <div className="msg-files">
            {m.files.map((f, i) => (
              <span key={i} className="file-chip">📎 {f.name || 'arquivo'}{f.size ? ` · ${fmtBytes(f.size)}` : ''}</span>
            ))}
          </div>
        )}
        {text && (resolveRef ? <CardRefText text={text} resolveRef={resolveRef} /> : text)}
      </Swipeable>
      {m.queued && <div className="msg-queued">Na fila</div>}
      {m.canceled && <div className="msg-canceled">⊘ Mensagem cancelada</div>}
      {m.ts ? <div className="msg-clock" title={fmtMsgTime(m.ts)}>{fmtClock(m.ts)}</div> : null}
    </div>
  )
}

/** Texto do agente sem balão (o trilho do turno já diz de quem é). Novo e sem Markdown: entra palavra a palavra. */
function AssistantBubble({ id, text, answer, done, voiceReady, speaking, onSpeak, resolveRef, fresh, ts }: {
  id: string
  ts?: number
  text: string
  answer: boolean
  /** Texto completo (não mais em streaming). */
  done: boolean
  voiceReady: boolean
  speaking: boolean
  onSpeak: (id: string, text: string) => void
  resolveRef?: CardRefResolver | null
  fresh: boolean
}): JSX.Element {
  const parsed = parseDownloads(text)
  const blur = fresh && !resolveRef && isPlainText(parsed.clean)
  return (
    <Swipeable quote={done ? quoteOf(id, 'Agent', parsed.clean) : null} className={`msg assistant${answer ? ' answer' : ' narration'}${fresh && !blur ? ' pop' : ''}`}>
      {parsed.clean && (blur ? <div className="md"><BlurText text={parsed.clean} /></div> : <Markdown text={parsed.clean} resolveRef={resolveRef} />)}
      {parsed.paths.map((path) => (
        <button key={path} type="button" className="msg-dl" onClick={() => triggerDownload(client.fileUrl(path), path)}>
          <Icon name="download" size={15} /> Baixar {basename(path)}
        </button>
      ))}
      {(answer || done) && parsed.clean && <PhoneCopy text={parsed.clean} />}
      {/* "Ouvir": na resposta final e na narração pronta, só quando o PC oferece voz (sintetizada lá). */}
      {(answer || done) && voiceReady && parsed.clean && (
        <button type="button" className={`msg-speak${speaking ? ' active' : ''}`} onClick={() => onSpeak(id, parsed.clean)}>
          <Icon name={speaking ? 'stop' : 'speaker'} size={15} /> {speaking ? 'Parar' : 'Ouvir'}
        </button>
      )}
      {ts ? <div className="msg-clock" title={fmtMsgTime(ts)}>{fmtClock(ts)}</div> : null}
    </Swipeable>
  )
}

/** O fim do raciocínio que ainda chega: os últimos ~140 caracteres, a partir do início de uma palavra. */
export function thinkingPreview(text: string, max = 140): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  const tail = flat.slice(-max)
  const cut = tail.indexOf(' ')
  return '…' + (cut > 0 && cut < 40 ? tail.slice(cut + 1) : tail)
}

/** Recolhido por padrão (como no PC): o raciocínio é longo e raramente é o que se quer ler no celular. Leve (cortado pelo PC): ao abrir, pede o inteiro.
 *  Ainda chegando (`final === false`): o cabeçalho mostra o fim do texto, acompanhando. */
function Thinking({ id, text, light, final }: { id?: string; text: string; light: boolean; final: boolean }): JSX.Element {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (open && light && id) void client.loadDetails([id]).catch(() => undefined)
  }, [open, light, id])
  const preview = !final && !open && text ? thinkingPreview(text) : ''
  return (
    <div className={`msg thinking${open ? ' open' : ''}${final ? '' : ' streaming'}`}>
      <button type="button" className="thinking-head" onClick={() => setOpen((o) => !o)}>
        {open ? '▾' : '▸'} <Icon name="brain" size={14} className="thinking-brain" /> Pensando…
        {preview ? <span className="thinking-preview">{preview}</span> : null}
      </button>
      {open && (
        <div className="thinking-body">
          {text}
          {light && <span className="thinking-more"><span className="spinner" /> carregando o resto…</span>}
        </div>
      )}
    </div>
  )
}

export const MessageItem = memo(function MessageItem({ m, flash, voiceReady, speakingId, onSpeak, resolveRef, fresh = false }: {
  m: ChatMsg
  flash: boolean
  voiceReady: boolean
  speakingId: string | null
  onSpeak: (id: string, text: string) => void
  resolveRef?: CardRefResolver | null
  /** Chegou agora (não é histórico): anima a entrada. */
  fresh?: boolean
}): JSX.Element | null {
  switch (m.kind) {
    case 'user':
      return <UserBubble m={m} flash={flash} resolveRef={resolveRef} fresh={fresh} />
    case 'assistant-text':
      return (
        <AssistantBubble
          id={m.id}
          text={m.text}
          answer={!!m.answer}
          done={!!m.final}
          voiceReady={voiceReady}
          speaking={speakingId === m.id}
          onSpeak={onSpeak}
          resolveRef={resolveRef}
          fresh={fresh}
          ts={m.ts}
        />
      )
    case 'thinking':
      return <Thinking id={m.id} text={m.text} light={!!m.light} final={m.final !== false} />
    case 'system':
      return (
        <div className="msg system session-chips">
          <span className="s-chip"><span className="s-dot" />sessão pronta</span>
          {m.model && <span className="s-chip"><b>{m.model}</b></span>}
        </div>
      )
    case 'error':
      return <div className="msg error">{m.text}</div>
    case 'status':
    case 'provider-switch':
    case 'account-switch':
      return <div className="msg system">{m.text}</div>
    case 'tarefa-aviso':
      // Um monitor agendado bateu (main/tarefas): a linha compacta, com o valor e o link.
      return (
        <div className="msg system tarefa-aviso">
          <IconBell size={13} />
          <b>{m.titulo} · bateu às {m.hora}</b>
          {m.valor && <span className="tarefa-aviso-valor"> · {m.valor}</span>}
          {m.fonte && /^https?:\/\//i.test(m.fonte) && (
            <a href={m.fonte} target="_blank" rel="noreferrer"> · fonte</a>
          )}
        </div>
      )
    case 'plan-suggest':
      return <PlanSuggestCard m={m} />
    case 'fundo-alerta':
      return <FundoAlertaCard m={m} parar={pararFundoCelular} />
    case 'question':
      return <PhoneQuestionCard m={m} />
    case 'tool-use':
      return <ToolCard m={m} />
    default:
      return null
  }
})
