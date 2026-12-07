/**
 * A lista de mensagens da conversa aberta, no chat resumido por resposta
 * (chatSteps, o mesmo do PC; StepItem): segue o fim enquanto o agente escreve
 * (só se você já estava no fim — lendo mais acima, a tela fica onde está), centra
 * a mensagem vinda da busca/mapa, "ir para o final" e puxar-para-atualizar no topo
 * (recarrega pelo `/api/history`, em silêncio, sem apagar a tela).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type TouchEvent } from 'react'
import { buildChatRows } from '@renderer/components/chatSteps'
import type { CardRefResolver } from '@renderer/components/Markdown'
import { client } from '../app/runtime'
import { isHiddenMessage } from '../core/reducer'
import { useStore } from '../core/store'
import { Icon } from '../ui/icons'
import { toggleSpeak, tts } from '../voice/tts'
import { groupTurns, liveDetail, liveText, Turn, turnStart, turnTail, type Live, type Row } from './ChatTurns'
import { MessageItem } from './MessageItem'
import { QuestionMap } from './QuestionMap'
import { StepItem } from './StepItem'
import { TarefasBolinha } from '@renderer/components/tarefas/TarefasBolinha'
import { PhoneUiProvider } from '../office/PhoneUiProvider'
import { acaoNoCelular, useTarefasDaConversaCelular } from './tarefasCelular'

const PULL_THRESHOLD = 64
const NEAR_BOTTOM = 80
const JUMP_AFTER = 220

type PullMode = 'hidden' | 'pulling' | 'ready' | 'refreshing'

/** `resolveRef`: só o chat do Agent Manager (aba Planos) — [[Nome]] de card na cor do tipo. */
export function MessageList({ onRefresh, resolveRef }: { onRefresh: () => Promise<unknown>; resolveRef?: CardRefResolver | null }): JSX.Element {
  const messages = useStore(client.store, (s) => s.messages)
  const loading = useStore(client.store, (s) => s.historyLoading)
  const hasOlder = useStore(client.store, (s) => s.hasOlder)
  const olderLoading = useStore(client.store, (s) => s.olderLoading)
  const hasNewer = useStore(client.store, (s) => s.hasNewer)
  const convId = useStore(client.store, (s) => s.convId)
  // Tarefas agendadas desta conversa: a bolinha no canto (o "ir para o final" sobe).
  const tarefas = useTarefasDaConversaCelular(convId)
  const scrollTo = useStore(client.store, (s) => s.scrollToMsg)
  const voiceReady = useStore(client.store, (s) => s.voiceReady)
  const speakingId = useStore(tts, (s) => s.speakingId)
  const busy = useStore(client.store, (s) => !!s.conversations.find((c) => c.id === s.convId)?.busy)
  const stalledSince = useStore(client.store, (s) => s.conversations.find((c) => c.id === s.convId)?.stalledSince)
  const compactingSince = useStore(client.store, (s) => s.conversations.find((c) => c.id === s.convId)?.compactingSince)
  const apiRetry = useStore(client.store, (s) => s.conversations.find((c) => c.id === s.convId)?.apiRetry)
  const lastSignalAt = useStore(client.store, (s) => s.conversations.find((c) => c.id === s.convId)?.lastSignalAt)
  const thinkingSince = useStore(client.store, (s) => s.conversations.find((c) => c.id === s.convId)?.thinkingSince)
  const waiting = useStore(client.store, (s): Live['waiting'] => {
    const p = s.conversations.find((c) => c.id === s.convId)?.permission
    return p?.questions ? 'question' : p ? 'permission' : null
  })
  // O chat resumido (o mesmo agrupamento do PC): cada resposta com a sua linha-resumo.
  const rows = useMemo(() => buildChatRows(messages.filter((m) => !isHiddenMessage(m)), { busy }), [messages, busy])
  // A linha ao vivo: o que faz agora, o detalhe do raciocínio, a ferramenta que roda e o último sinal.
  const live = useMemo((): Live | null => {
    if (!busy) return null
    const text = liveText(rows)
    const tail = turnTail(rows)
    const signal = Math.max(lastSignalAt ?? 0, tail.lastTs ?? 0) || undefined
    const label = !tail.toolSince && thinkingSince ? 'Pensando…' : text
    return { text, detail: liveDetail(label, tail.last), since: turnStart(rows), lastSignalAt: signal, toolSince: tail.toolSince, thinkingSince, waiting, stalledSince, compactingSince, apiRetry }
  }, [busy, rows, lastSignalAt, thinkingSince, waiting, stalledSince, compactingSince, apiRetry])
  const blocks = useMemo(() => groupTurns(rows, busy && !loading), [rows, busy, loading])
  const lastBlock = blocks[blocks.length - 1]
  const model = useStore(client.store, (s) => s.conversations.find((c) => c.id === s.convId)?.model)
  // Conteúdo novo x histórico: as linhas que já estavam quando a conversa carregou
  // aparecem prontas; só as que chegam depois animam (BlurText, CountUp, entrada).
  const seen = useRef<{ conv: string | null; keys: Set<string> | null }>({ conv: null, keys: null })
  if (seen.current.conv !== convId || loading) seen.current = { conv: convId, keys: null }
  if (!loading && !seen.current.keys) seen.current.keys = new Set(rows.map((r) => r.key))
  const baseline = seen.current.keys
  const isFresh = useCallback((key: string) => !!baseline && !baseline.has(key), [baseline])
  const renderRow = (r: Row, fresh: boolean): JSX.Element =>
    r.type === 'step' ? (
      <StepItem key={r.key} step={r} flash={flash} voiceReady={voiceReady} speakingId={speakingId} onSpeak={toggleSpeak} resolveRef={resolveRef} fresh={fresh} />
    ) : (
      <MessageItem
        key={r.key}
        m={r.msg}
        flash={flash !== null && r.msg.id === flash}
        voiceReady={voiceReady}
        speakingId={speakingId}
        onSpeak={toggleSpeak}
        resolveRef={resolveRef}
        fresh={fresh}
      />
    )
  const boxRef = useRef<HTMLDivElement>(null)
  const nearBottom = useRef(true)
  const [far, setFar] = useState(false)
  const [flash, setFlash] = useState<string | null>(null)
  const [pull, setPull] = useState<PullMode>('hidden')
  const [olderError, setOlderError] = useState(false)
  const pullRef = useRef({ active: false, startY: 0, over: false })
  // "Carregar anteriores": a página entra NA FRENTE — a rolagem fica na mesma mensagem (compensa a altura que entrou acima).
  const anchor = useRef<{ top: number; height: number } | null>(null)

  const measure = useCallback(() => {
    const box = boxRef.current
    if (!box) return
    const dist = box.scrollHeight - box.scrollTop - box.clientHeight
    nearBottom.current = dist < NEAR_BOTTOM
    setFar(dist > JUMP_AFTER)
  }, [])

  // Conversa nova aberta: começa no fim.
  useEffect(() => {
    nearBottom.current = true
  }, [convId])

  // Conteúdo mudou: no fim → acompanha; lendo acima → fica onde está (o React não recria a lista).
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box || loading) return
    if (anchor.current && !olderLoading) {
      const a = anchor.current
      anchor.current = null
      box.scrollTop = a.top + (box.scrollHeight - a.height)
      measure()
      return
    }
    if (scrollTo) {
      const el = box.querySelector<HTMLElement>(`[data-mid="${CSS.escape(scrollTo)}"]`)
      if (el) {
        el.scrollIntoView({ block: 'center' })
        setFlash(scrollTo)
        client.clearScrollTarget()
        setTimeout(() => setFlash((f) => (f === scrollTo ? null : f)), 2200)
        measure()
        return
      }
    }
    if (nearBottom.current) box.scrollTop = box.scrollHeight
    measure()
  }, [messages, loading, scrollTo, olderLoading, measure])

  /** "Ir para o final": numa janela do mapa (há mensagens depois dela), recarrega as últimas e desce. */
  const toBottom = (): void => {
    const box = boxRef.current
    if (!box) return
    if (hasNewer && convId) {
      nearBottom.current = true
      void client.loadHistory(convId, true).catch(() => undefined)
      return
    }
    box.scrollTop = box.scrollHeight
    measure()
  }

  const loadOlder = (): void => {
    const box = boxRef.current
    if (!box || olderLoading) return
    anchor.current = { top: box.scrollTop, height: box.scrollHeight }
    setOlderError(false)
    void client.loadOlder().catch(() => setOlderError(true))
  }

  // ---- puxar para atualizar --------------------------------------------------------
  const onTouchStart = (e: TouchEvent): void => {
    if (pull === 'refreshing') return
    const box = boxRef.current
    pullRef.current = { active: !!box && box.scrollTop <= 0, startY: e.touches[0].clientY, over: false }
  }
  const onTouchMove = (e: TouchEvent): void => {
    const p = pullRef.current
    const box = boxRef.current
    if (!p.active || pull === 'refreshing' || !box) return
    if (box.scrollTop > 0) {
      p.active = false
      setPull('hidden')
      return
    }
    const dy = e.touches[0].clientY - p.startY
    if (dy <= 0) {
      p.over = false
      setPull('hidden')
      return
    }
    p.over = dy > PULL_THRESHOLD
    setPull(p.over ? 'ready' : 'pulling')
  }
  const onTouchEnd = (): void => {
    const p = pullRef.current
    if (!p.active || pull === 'refreshing') return
    p.active = false
    if (!p.over) return setPull('hidden')
    setPull('refreshing')
    const done = (): void => setPull('hidden')
    onRefresh().then(done, done)
  }

  // O gesto a partir do topo trava a rolagem nativa (o "bounce" brigaria com o "solte para atualizar").
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const block = (e: globalThis.TouchEvent): void => {
      if (pullRef.current.active && box.scrollTop <= 0 && e.cancelable) {
        const dy = e.touches[0].clientY - pullRef.current.startY
        if (dy > 0) e.preventDefault()
      }
    }
    box.addEventListener('touchmove', block, { passive: false })
    return () => box.removeEventListener('touchmove', block)
  }, [])

  return (
    <div className={`messages-wrap${tarefas.length ? ' com-tarefas' : ''}`}>
      {pull !== 'hidden' && (
        <div className="bar reconnect pull-bar">
          <span className="spinner" />
          {pull === 'refreshing' ? 'Atualizando…' : pull === 'ready' ? 'Solte para atualizar' : 'Puxe para atualizar'}
        </div>
      )}
      <div
        ref={boxRef}
        className="messages"
        onScroll={measure}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
      >
        {loading ? (
          <div className="messages-loading"><span className="spinner" /> Carregando mensagens…</div>
        ) : rows.length === 0 ? (
          <div className="messages-empty">Nenhuma mensagem ainda. Envie um comando para começar.</div>
        ) : (
          <>
            {hasOlder && (
              <div>
                {olderError && <p role="alert">Não foi possível carregar as mensagens anteriores. Tente novamente.</p>}
                <button type="button" className="load-older" disabled={olderLoading} aria-busy={olderLoading} onClick={loadOlder}>
                  {olderLoading ? <><span className="spinner" /> Carregando…</> : <><Icon name="up" size={14} /> {olderError ? 'Tentar novamente' : 'Mostrar mensagens anteriores'}</>}
                </button>
              </div>
            )}
            {blocks.map((b) =>
              b.kind === 'turn' ? (
                <Turn
                  key={b.key}
                  rows={b.rows}
                  model={model}
                  live={b === lastBlock ? live : null}
                  isFresh={isFresh}
                  renderRow={renderRow}
                />
              ) : (
                renderRow(b.row, isFresh(b.key))
              )
            )}
          </>
        )}
      </div>
      <QuestionMap />
      {far && (
        <button type="button" className="jump-bottom" title="Ir para o final" aria-label="Ir para o final" onClick={toBottom}>
          <Icon name="down" size={22} strokeWidth={2} />
        </button>
      )}
      {tarefas.length > 0 && (
        <PhoneUiProvider>
          <TarefasBolinha key={convId ?? ''} tarefas={tarefas} acao={acaoNoCelular} celular />
        </PhoneUiProvider>
      )}
    </div>
  )
}
