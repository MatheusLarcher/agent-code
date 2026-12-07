import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { marcarPrimeirosPassos, PrimeirosPassos, primeirosPassosFeito } from './onboarding/PrimeirosPassos'
import { BancoEtiqueta } from './BancoEtiqueta'
import { AvisoEspera } from './AvisoEspera'
import type { SettingsTab } from '../ui/SettingsModal'
import type {
  BackgroundTask,
  FileAttachment,
  FileRefAttachment,
  ImageAttachment,
  PickedElement,
  QueuedAfterInterrupt
} from '@shared/ipc'
import { contextLimitFor, fastModeTransport } from '@shared/ipc'
import { apiRetryText, type ApiRetryState } from '@shared/apiRetry'
import type { TurnRecovery, UIMessage } from '../types'
import type { CrewMember } from '../crew'
import { MessageList, type TtsControls } from './MessageList'
import { ChatLoader } from './ChatLoader'
import { Composer, type RefProject } from './Composer'
import type { DraftMedia } from '../inlineMedia/inlineAttachments'
import { CrewChip } from './CrewChip'
import { QueueStrip } from './QueueStrip'
import { ModelEffortPicker } from './ModelEffortPicker'
import { BackgroundTasksCard } from './ActivityPanels'
import { PromptSuggestionChip } from './PromptSuggestionChip'
import type { ComposerInject } from './promptSuggestion'
import { VigiaChip, type VigiaDoubt } from './VigiaChip'
import { IconClock, IconHelp, IconChevronDown, IconZap } from './Icons'
import { TokenUsagePanel } from './TokenUsagePanel'
import { UsageMiniBar } from './UsageMiniBar'
import { fmtDuration } from './fmtDuration'
import { useTurnTimeTotals } from './useTurnTimeTotals'
import { emptyUsageMap, type UsageMap } from '../tokenUsageTree'
import { useChatDisplay } from './chatDisplay'
import { useQuoteComments } from './quoteComment/useQuoteComments'
import { CentralBackButton } from '../central/CentralBackButton'
import { ChatOpacityControl } from './ChatOpacityControl'
import { ChatContextDetails } from './ChatContextDetails'
import { SuporteRemotoFaixa } from '../suporte/SuporteRemotoFaixa'
import { AvisoControle } from './AvisoControle'
import { useSobComposer } from './useSobComposer'
import './chatTextura.css'

/** Live elapsed time of the running task; when idle, the last task's duration. `totalMs`: o somado dos turnos já terminados. */
function RunTimer({ since, lastMs, totalMs }: { since: number | null; lastMs: number | null; totalMs: number | null }): JSX.Element | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (since == null) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [since])

  const total =
    totalMs != null && totalMs > 0 ? (
      <span className="tok time total" title="Tempo somado de todas as tarefas desta conversa (turnos já terminados)">
        Σ {fmtDuration(totalMs)}
      </span>
    ) : null
  if (since != null) {
    return (
      <>
        <span className="tok time running" title="Tempo da tarefa em execução">
          ⏱ {fmtDuration(Math.max(0, now - since))}
        </span>
        {total}
      </>
    )
  }
  if (lastMs != null) {
    return (
      <>
        <span className="tok time" title="Duração da última tarefa">
          ⏱ {fmtDuration(lastMs)}
        </span>
        {total}
      </>
    )
  }
  return total
}

/**
 * A faixa de "ocupado". Enquanto o turno responde, é a mensagem de sempre;
 * quando o main avisa que ele emudeceu além do limiar, vira o tempo de silêncio.
 *
 * É um componente à parte por causa do relógio: o contador precisa de um tique
 * por segundo, e mantê-lo no corpo do `ChatPanel` re-renderizaria a lista de
 * mensagens inteira a cada segundo. Aqui o tique só repinta a faixa — e só
 * existe enquanto há silêncio a contar.
 *
 * O texto afirma o que é observável ("sem resposta há X"), não um diagnóstico:
 * o turno continua vivo e pode terminar sozinho. Nada é cancelado por isto.
 */
/** O agente parou esperando o usuário (permissão ou pergunta): a faixa diz isso, sem relógio. */
export type WaitingOn = 'permission' | 'question'

const WAITING_TEXT: Record<WaitingOn, string> = {
  permission: 'Agent aguarda sua permissão',
  question: 'Agent aguarda sua resposta'
}

function WorkingBanner({
  stalledSince,
  compacting,
  apiRetry,
  waiting
}: {
  stalledSince?: number
  compacting?: boolean
  apiRetry?: ApiRetryState
  waiting?: WaitingOn
}): JSX.Element {
  const [now, setNow] = useState(() => Date.now())
  // O relógio só tique com algo a contar: o silêncio ou o prazo da nova tentativa.
  const ticking = !!stalledSince || !!apiRetry
  useEffect(() => {
    if (!ticking) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [ticking])

  return (
    <div className={`working-banner${stalledSince ? ' stalled' : ''}`} role="status" aria-live="polite">
      <ChatLoader className="working-loader" compacting={compacting && !apiRetry} />
      <span className="working-text">
        {stalledSince ? (
          <>Sem resposta há {fmtDuration(Math.max(0, now - stalledSince))}</>
        ) : apiRetry ? (
          <>{apiRetryText(apiRetry, now)}</>
        ) : waiting ? (
          <>{WAITING_TEXT[waiting]}</>
        ) : compacting ? (
          <>
            Agent está compactando a conversa<span className="working-dots" />
          </>
        ) : (
          <>
            Agent está trabalhando<span className="working-dots" />
          </>
        )}
      </span>
    </div>
  )
}

function RecoveryCard({ recovery, onRetry, onCancel }: { recovery: TurnRecovery; onRetry: () => void; onCancel: () => void }): JSX.Element {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const stopped = recovery.scheduledAt <= 0
  const remaining = Math.max(0, recovery.scheduledAt - now)
  const when = stopped
    ? `Tentativas automáticas encerradas (${recovery.attempt}/${recovery.maxAttempts})`
    : `Nova tentativa em ${fmtDuration(remaining)} · ${new Date(recovery.scheduledAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  return (
    <div className="recovery-card" role="status">
      <span className="recovery-clock"><IconClock size={15} /></span>
      <div className="recovery-copy">
        <strong>{recovery.reason === 'limit' ? 'Limite do Claude atingido' : 'Resposta interrompida'}</strong>
        <span>{when}</span>
      </div>
      <button type="button" className="recovery-action" onClick={onRetry}>Tentar agora</button>
      <button type="button" className="recovery-action subtle" onClick={onCancel}>Cancelar</button>
    </div>
  )
}

interface Props {
  messages: UIMessage[]
  /** Whether a conversation is selected (composer enabled). */
  hasActive: boolean
  busy: boolean
  /** Epoch ms do último sinal de vida, quando o turno está sem responder além
   *  do limiar. Ausente = trabalhando normalmente. */
  stalledSince?: number
  /** Epoch ms do início da compactação em curso (evento `compacting`): a linha
   *  ao vivo e a faixa viram o aviso "Compactando a conversa…". */
  compactingSince?: number
  /** Nova tentativa da API agendada pelo CLI (evento `api-retry`): a faixa diz o
   *  motivo e quanto falta. Perde só para o "sem resposta". */
  apiRetry?: ApiRetryState
  /** O agente parou esperando o usuário (permissão pendente ou pergunta): a faixa
   *  e a linha ao vivo dizem isso. Acima de "trabalhando"/compactando; abaixo de
   *  "sem resposta" e da nova tentativa. */
  waitingOn?: WaitingOn
  /** Independent high-risk permission warning, constrained to the chat column. */
  windowsControlEnabled: boolean
  onDisableWindowsControl: () => void
  tokens: { context: number; output: number; cost: number; lastOutput?: number; lastCost?: number }
  /** Acumulador ao vivo de consumo de tokens desta conversa, para o painel
   *  expansível no cabeçalho (ver TokenUsagePanel). */
  usageMap?: UsageMap
  chips: PickedElement[]
  onChipsConsumed: () => void
  onSend: (
    text: string,
    images: ImageAttachment[],
    files: FileAttachment[],
    fileRefs: FileRefAttachment[],
    elements: PickedElement[]
  ) => void
  onInterrupt: () => void
  /** Resend a user message whose turn failed (its bubble shows a retry button). */
  onRetry: (msgId: string) => void
  /** Troca manual de conta a partir de uma nota do chat. */
  onUseAccount?: (accountId: string, continueTask: boolean) => void
  composerRef: RefObject<HTMLElement | null>
  /** Projects from history, offered in the composer's @ reference menu. */
  projects: RefProject[]
  /** Active conversation's project root — searched by the "@" autocomplete. */
  projectRoot: string | null
  /** Active conversation id — resets the message window when it changes. */
  convId: string | null
  /** Ao lado do título "Chat" (ex.: o "Plano: …" da conversa de implementação). */
  headerExtra?: ReactNode
  /** Só no chat do Agent Manager: o botão "Iniciar questionário", à direita da
   *  linha do modelo. Sem a prop, o chat não muda. */
  onQuestionnaire?: () => void
  /** Id of a message to scroll to (from a search hit), or null. */
  scrollToId?: string | null
  /** Bumped on each search-hit navigation so repeats re-trigger the scroll. */
  scrollSeq?: number
  /** Saved draft for the active conversation (restored into the composer). */
  draft: string
  /** Anexos do rascunho (ver Composer.draftMedia). */
  draftMedia?: readonly unknown[]
  /** Persist a conversation's composer draft — called with an explicit convId
   *  (blur / conversation switch / send), not on every keystroke. */
  onDraftChange: (convId: string, text: string, media?: DraftMedia[]) => void
  /** True when the active conversation's project folder no longer exists — the
   *  composer is blocked (read-only) and interacting shows the error. */
  projectMissing: boolean
  /** Error shown when the user interacts with the blocked composer. */
  projectMissingMsg: string
  onSelectProjectFolder?: () => void
  /** Messages waiting to be sent (agent busy), shown above the composer. */
  queued: { id: string; text: string; thumbs: string[] }[]
  onDeleteQueued: (id: string) => void
  /** Botão "agora": manda a mensagem da fila para dentro da tarefa em andamento. */
  onSendQueuedNow?: (id: string) => void
  recovery?: TurnRecovery
  onRetryRecovery: () => void
  onCancelRecovery: () => void
  /** True when the agent asked a question (AskUserQuestion) and its modal was
   *  minimized (clicked outside / Esc) — shows a chip to reopen it. */
  pendingQuestion: boolean
  /** Reopens the minimized question modal (chip's onClick). */
  onReopenQuestion: () => void
  /** Dúvida levantada pelo vigia nesta conversa (null = nenhuma pendente). */
  vigiaAlert?: VigiaDoubt | null
  /** Descarta o aviso do vigia. */
  onDismissVigia?: () => void
  /** Manda a RESPOSTA do usuário ao agente pelo caminho normal (entra na fila). */
  onAnswerVigia?: (question: string, answer: string) => void
  /** Quem do elenco está trabalhando agora — o chip acima do composer. */
  crewWorking?: CrewMember[]
  /** Abre o painel de agentes (o chip é só o atalho pra ele). */
  onOpenAgents?: () => void
  backgroundTasks?: BackgroundTask[]
  /** Para UMA tarefa de fundo (o turno segue); o App avisa a falha. */
  onStopBackgroundTask?: (taskId: string) => Promise<unknown>
  /** Sugestão do próximo prompt da conversa (chip acima do composer, só sem turno rodando). */
  suggestion?: string
  /** Texto pronto vindo de fora (ex.: "Pedir para o agente conferir" do git): entra no campo, sem enviar. */
  externalInject?: { convId: string; text: string; nonce: number } | null
  /** O chip foi usado: o texto já foi para o campo; o App a tira (some também no celular). */
  onUseSuggestion?: () => void
  queuedAfterInterrupt?: QueuedAfterInterrupt[]
  /** When the active conversation's task started (ms epoch), or null if idle. */
  runningSince: number | null
  /** Duration (ms) of the last finished task, shown when idle. */
  lastDurationMs: number | null
  /** First-run "Conectar": pick a folder, open the first chat and connect. */
  onStart?: () => void
  /** Card "Conectar conta" (só vem quando nenhum provedor está conectado):
   *  substitui o texto e o "Conectar" do estado vazio; com mensagens, fica
   *  acima do campo de mensagem. */
  connectAccount?: React.ReactNode
  /** Abre as Configurações numa aba (a apresentação inicial leva a cada módulo). */
  onOpenSettings?: (tab: SettingsTab) => void
  /** O aviso da fila do projeto (plano na fila, resposta guardada, implantação na pasta). */
  projectNotice?: React.ReactNode
  /** No topo da conversa, abaixo do cabeçalho: o resumo "Desde que você saiu". */
  topNotice?: React.ReactNode
  /** Read-aloud state/handler (TTS lives in App). */
  tts: TtsControls
  /** Model picker (mirrored above the composer). Stays open even while the agent
   *  is BUSY — the model is fixed for the life of a session, so a change made
   *  mid-turn is deferred and applied at the next queue handoff (or the next
   *  message you type) instead of restarting the running turn. Locked only when
   *  there's no active conversation to apply it to. */
  models: { id: string; label: string }[]
  model: string
  /**
   * O modelo em que o turno REALMENTE roda — `runningModel(conv)`, não o valor
   * do seletor.
   *
   * Existe separado de `model` porque em Automático o seletor guarda o sentinel
   * `auto`, que não está em `CONTEXT_LIMITS`: derivar a barra de contexto dali
   * mostrava o denominador padrão de 200k mesmo num turno rodando num modelo de
   * 1M. O seletor precisa do sentinel (é o que ele exibe como escolha); a barra
   * precisa do modelo concreto.
   */
  runningModel: string
  modelLocked: boolean
  onModelChange: (id: string) => void
  /** Called when the user clicks the model picker while it's locked (no active
   *  conversation), so App can show a hint. */
  onModelLockedClick: () => void
  /** Reasoning effort selector — shown beside the model picker. Os níveis
   *  concretos do modelo; vazio (Ollama) esconde o controle. */
  effortLevels: { value: string; label: string }[]
  effort: string
  /** TypeSafe configurado: o controle oferece a posição Automático. */
  effortAutoAvailable?: boolean
  /** O esforço que o decisor escolheu no último turno, com o esforço em
   *  Automático — o botão mostra "Auto · Alto". */
  runningEffort?: string
  effortLocked: boolean
  onEffortChange: (level: string) => void
  /** Modo rápido toggle — only rendered when the current model supports fast mode
   *  (`fastModeAvailable`), since the API rejects it on every other model. */
  fastModeAvailable: boolean
  fastMode: boolean
  onFastModeChange: (on: boolean) => void
  /** Conversa aberta pela Central: mostra "← Central" no topo (o App decide quando). */
  onBackToCentral?: () => void
}

const fmt = (n: number): string => {
  if (n >= 1e12) return `${(n / 1e12).toFixed(1)}t` // trilhão
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}b` // bilhão
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}m` // milhão
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k` // mil
  return String(n)
}

/** The model's context limit, formatted compactly (1_000_000 → "1M", 200_000 → "200K"). */
const fmtLimit = (n: number): string => {
  if (n >= 1e6) return `${Number((n / 1e6).toFixed(1))}M`
  if (n >= 1000) return `${Math.round(n / 1000)}K`
  return String(n)
}

/** Context-window usage bar: how much of the model's input window the last
 *  request filled. `context` is the real input size (input + cache tokens) of
 *  the last model request; the denominator is the model's own context limit. */
/** Tooltip for the fast-mode toggle. The trade-off genuinely differs by
 *  provider, so the text must not be shared: Anthropic bills fast mode at a
 *  higher per-token price, while the GPT models run on the ChatGPT subscription
 *  and are not billed per token at all — promising a price increase there would
 *  be simply false. */
export function fastModeTitle(model: string, on: boolean): string {
  const codex = fastModeTransport(model) === 'codex-priority'
  const cost = codex
    ? 'sem custo por token (usa sua assinatura ChatGPT), mas pode consumir o limite do plano mais rápido'
    : 'cobrado como uso extra (precisa estar ativo na conta Claude) e com custo por token maior'
  const gain = codex ? '~1,6x mais rápidas' : 'até ~2,5x mais rápidas'
  return on
    ? `Modo rápido ATIVO — respostas ${gain}, ${cost}. Clique para desativar.`
    : `Modo rápido — respostas ${gain}, ${cost}. Bom para iteração e depuração ao vivo.`
}

function ContextBar({ context, model }: { context: number; model: string }): JSX.Element {
  const limit = contextLimitFor(model)
  const pct = Math.min(100, limit > 0 ? (context / limit) * 100 : 0)
  const level = pct >= 95 ? 'crit' : pct >= 80 ? 'warn' : 'ok'
  return (
    <div
      className={`ctx-bar ${level}`}
      title={
        `Contexto de entrada — o que está sendo enviado ao modelo (a janela que ele recebe): ` +
        `${context.toLocaleString('pt-BR')} de ${limit.toLocaleString('pt-BR')} tokens (${pct.toFixed(1)}%)`
      }
    >
      <span className="ctx-bar-cap">entrada</span>
      <span className="ctx-bar-track">
        <span className="ctx-bar-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="ctx-bar-val">
        {fmt(context)} / {fmtLimit(limit)}
      </span>
    </div>
  )
}

export function ChatPanel(props: Props): JSX.Element {
  const { messages, hasActive, busy, tokens } = props
  // Limite/erro com nova tentativa agendada: a conversa segue ocupada (fila e
  // Parar), mas a tela mostra só o cartão da espera, não "trabalhando/pensando".
  const onHold = !!props.recovery && props.recovery.scheduledAt > 0
  const [tokenPanelOpen, setTokenPanelOpen] = useState(false)
  const [contextOpen, setContextOpen] = useState(false)
  // O texto que o chip da sugestão põe no campo (a cada nonce novo, sem enviar).
  const [inject, setInject] = useState<ComposerInject | null>(null)
  const ext = props.externalInject
  const extApplied = useRef(ext?.nonce)
  useEffect(() => {
    // Cada pedido entra uma vez só, na conversa dele (voltar a ela depois não repete).
    if (!ext || ext.nonce === extApplied.current || ext.convId !== props.convId) return
    extApplied.current = ext.nonce
    setInject((prev) => ({ text: ext.text, nonce: (prev?.nonce ?? 0) + 1 }))
  }, [ext?.nonce, ext?.convId === props.convId])
  // Apresentação inicial: até o 1º pedido (em qualquer conversa) ou o "pular".
  const [passosFeitos, setPassosFeitos] = useState(primeirosPassosFeito)
  const concluirPassos = (): void => {
    marcarPrimeirosPassos()
    setPassosFeitos(true)
  }
  useEffect(() => {
    if (!passosFeitos && messages.length > 0) concluirPassos()
  }, [messages.length, passosFeitos])
  // Compacto (chat minimizado do planejamento): sem consumo e sem o aviso do Windows.
  const { compact, hideWindowsBanner, hideLastUsage, usageMini, onComposerHasText } = useChatDisplay()
  // "Comentar" num bloco da resposta: "[trecho N]" inline no cursor do campo de mensagem.
  const quote = useQuoteComments(messages)
  // O total somado da conversa (os turnos já terminados), ao lado do tempo da tarefa.
  const timeTotals = useTurnTimeTotals(props.convId, props.runningSince != null)
  // Cada envio abre o "!" do aviso de controle por uns segundos.
  const [envios, setEnvios] = useState(0)
  const onSend: typeof props.onSend = (...args) => {
    setEnvios((n) => n + 1)
    return props.onSend(...args)
  }
  // Mensagens passam por baixo da caixa de digitação, esmaecendo (só no chat normal).
  const sob = useSobComposer(!compact)
  return (
    <section className={`chat-panel${compact ? '' : ' chat-textura sob-composer'}`} ref={sob}>
      {!compact && (
        <div className="chat-header">
          {props.onBackToCentral && <CentralBackButton onBack={props.onBackToCentral} />}
          <span className="chat-title">Chat</span>
          {props.headerExtra}
          {usageMini ? (
            // O chat flutuante do Escritório: só a barrinha fatiada; o mouse mostra os detalhes e o clique abre o painel.
            <UsageMiniBar
              convId={props.convId}
              tokens={tokens}
              usageMap={props.usageMap ?? emptyUsageMap}
              model={props.runningModel}
              runningSince={props.runningSince}
              lastDurationMs={props.lastDurationMs}
              timeTotals={timeTotals}
              open={tokenPanelOpen}
              onToggle={() => setTokenPanelOpen((v) => !v)}
            />
          ) : (
            <div className="token-meter" title="Consumo geral desta conversa">
              <RunTimer since={props.runningSince} lastMs={props.lastDurationMs} totalMs={timeTotals?.totalMs ?? null} />
              <ContextBar context={tokens.context} model={props.runningModel} />
              <span className="tok out">↑ {fmt(tokens.output)} saída</span>
              <span className="tok cost">~${tokens.cost.toFixed(2)}</span>
              <button
                type="button"
                className={`token-meter-expand${tokenPanelOpen ? ' open' : ''}`}
                onClick={() => setTokenPanelOpen((v) => !v)}
                title={tokenPanelOpen ? 'Esconder detalhamento de tokens' : 'Ver detalhamento de tokens por agente/subagente'}
                aria-expanded={tokenPanelOpen}
                aria-label="Detalhar consumo de tokens"
              >
                <IconChevronDown size={13} />
              </button>
            </div>
          )}
          <button type="button" className="chat-context-toggle" aria-label="Detalhar contexto recebido" aria-expanded={contextOpen} onClick={() => setContextOpen((v) => !v)}>
            Contexto <IconChevronDown size={13} />
          </button>
          <ChatOpacityControl />
        </div>
      )}

      {compact && props.onBackToCentral && (
        <div className="central-back-strip">
          <CentralBackButton onBack={props.onBackToCentral} />
        </div>
      )}

      {!compact && contextOpen && <ChatContextDetails convId={props.convId} messages={messages} />}

      {!compact && tokenPanelOpen && (
        <div className="token-meter-panel">
          <TokenUsagePanel convId={props.convId} liveMap={props.usageMap ?? emptyUsageMap} cost={usageMini ? tokens.cost : undefined} />
        </div>
      )}

      {/* Um só "!" para controle do Windows e administrador do Linux; abre ao enviar. */}
      {!compact && !hideWindowsBanner && (
        <AvisoControle windows={!!props.windowsControlEnabled} onDesativar={props.onDisableWindowsControl} pulso={envios} />
      )}

      {/* Suporte remoto a clientes: campo do código e estado da sessão desta conversa. */}
      {!compact && props.convId && <SuporteRemotoFaixa convId={props.convId} />}

      {props.topNotice}

      {/* A faixa do topo só quando há algo a avisar; "trabalhando" já está no bloco de atividade do chat. */}
      {busy && !onHold && (props.stalledSince || props.apiRetry || props.waitingOn || props.compactingSince != null) && (
        <WorkingBanner stalledSince={props.stalledSince} compacting={props.compactingSince != null} apiRetry={props.apiRetry} waiting={props.waitingOn} />
      )}

      {messages.length === 0 && hasActive && !passosFeitos && !compact && (
        <div className="empty-state empty-state-passos">
          <PrimeirosPassos
            conectarConta={props.connectAccount ?? null}
            onExemplo={(text) => setInject((prev) => ({ text, nonce: (prev?.nonce ?? 0) + 1 }))}
            onPular={concluirPassos}
            onAbrirConfiguracoes={props.onOpenSettings}
          />
        </div>
      )}

      {messages.length === 0 && !(hasActive && !passosFeitos && !compact) && (
        <div className="empty-state">
          <div className="empty-logo">✦</div>
          <h2>Claude Code</h2>
          {props.connectAccount ? props.connectAccount : (<>
          <p>
            {hasActive
              ? 'Peça ao Claude para construir, editar ou pesquisar. Ele abre uma janela do Chrome quando precisar.'
              : 'Conecte na sua conta do Claude Code para começar. Você escolhe a pasta do projeto e o app cria a primeira conversa.'}
          </p>
          {!hasActive && props.onStart && (
            <button className="btn primary empty-connect" onClick={props.onStart}>
              Conectar
            </button>
          )}
          </>)}
        </div>
      )}

      <MessageList
        key={`message-list:${props.convId ?? 'none'}`}
        atividade={<CrewChip working={props.crewWorking ?? []} onOpen={() => props.onOpenAgents?.()} />}
        convId={props.convId}
        messages={messages}
        scrollToId={props.scrollToId}
        scrollSeq={props.scrollSeq}
        busy={busy}
        onHold={onHold}
        compactingSince={props.compactingSince}
        waiting={props.waitingOn}
        tts={props.tts}
        onRetry={props.onRetry}
        onUseAccount={props.onUseAccount}
        quote={quote.list}
      />

      {props.recovery && (
        <RecoveryCard recovery={props.recovery} onRetry={props.onRetryRecovery} onCancel={props.onCancelRecovery} />
      )}

      {messages.length > 0 && props.connectAccount}

      <QueueStrip queued={props.queued} onDelete={props.onDeleteQueued} onSendNow={props.onSendQueuedNow} />

      {props.projectNotice}

      {props.vigiaAlert && (
        <VigiaChip
          question={props.vigiaAlert.question}
          options={props.vigiaAlert.options}
          onDismiss={() => props.onDismissVigia?.()}
          onAnswer={(answer) => props.onAnswerVigia?.(props.vigiaAlert!.question, answer)}
        />
      )}

      {props.pendingQuestion && (
        <button type="button" className="pending-question-chip" onClick={props.onReopenQuestion}>
          <IconHelp size={15} />
          <span>O agente fez uma pergunta — toque para responder</span>
        </button>
      )}

      {/* Quem está trabalhando agora, à mão do composer — é para cá que o
          usuário olha enquanto espera. Um clique abre o elenco, com o detalhe.
          Some sozinho quando ninguém trabalha.
          Substitui a antiga linha "N subagentes trabalhando": mesma informação,
          com o papel de cada um, e sem duas faixas dizendo o mesmo.
          O que cada subagente faz fica na linha do tempo, como filho da
          chamada Task/Agent (ChatSubagent.tsx). */}

      <BackgroundTasksCard tasks={props.backgroundTasks ?? []} onStop={props.onStopBackgroundTask} />
      {/* O Stop insiste sozinho até parar tudo (agentSession.interrupt): sem o aviso "não cancelou tudo". */}
      <PromptSuggestionChip
        text={busy ? undefined : props.suggestion}
        onUse={(text) => {
          setInject((prev) => ({ text, nonce: (prev?.nonce ?? 0) + 1 }))
          props.onUseSuggestion?.()
        }}
      />

      {!compact && <AvisoEspera convId={props.convId} />}
      <div className="composer-bar">
        {/* Só o questionário; modelo/esforço ficam na caixa e o consumo abaixo dela. */}
        {props.onQuestionnaire && (
          <button
            type="button"
            className="questionnaire-btn"
            title="O Agent Manager faz as perguntas em aberto deste planejamento, até 4 por vez. Com ele ocupado, o pedido entra na fila."
            onClick={props.onQuestionnaire}
          >
            <IconHelp size={13} />
            <span>Iniciar questionário</span>
          </button>
        )}
      </div>

      {props.projectMissing && (
        <div className="project-missing-banner" role="alert">
          <div>
            <strong>Pasta do projeto não localizada neste computador</strong>
            <p>{props.projectMissingMsg}</p>
          </div>
          <button className="btn primary" type="button" onClick={() => props.onSelectProjectFolder?.()}>
            Selecionar pasta
          </button>
        </div>
      )}

      <Composer
        disabled={!hasActive}
        busy={busy}
        chips={props.chips}
        onChipsConsumed={props.onChipsConsumed}
        onSend={onSend}
        quoteLink={quote.link}
        onInterrupt={props.onInterrupt}
        textareaRef={props.composerRef}
        projects={props.projects}
        convId={props.convId}
        draft={props.draft}
        draftMedia={props.draftMedia}
        onDraftChange={props.onDraftChange}
        inject={inject}
        projectMissing={props.projectMissing}
        projectMissingMsg={props.projectMissingMsg}
        projectRoot={props.projectRoot}
        onHasTextChange={onComposerHasText}
        footer={
          !compact ? (
            <>
              {!hideLastUsage && (
                <div className="last-usage-float" aria-label="Consumo da última resposta">
                  <span className="last-usage-title">Última resposta</span>
                  <span className="tok in" title="Tokens de entrada enviados ao modelo na última resposta">
                    ↓ {fmt(tokens.context)} entrada
                  </span>
                  <span className="tok out">↑ {fmt(tokens.lastOutput ?? 0)} saída</span>
                  <span className="tok cost">~${(tokens.lastCost ?? 0).toFixed(2)}</span>
                </div>
              )}
              {/* Onde as conversas estão gravadas (este PC / nuvem), ao lado do consumo. */}
              <BancoEtiqueta onAbrirDados={props.onOpenSettings ? () => props.onOpenSettings?.('dados') : undefined} />
            </>
          ) : undefined
        }
        toolbar={
          <>
            {/* Modelo e esforço num botão só (sem conversa ele só explica por quê). */}
            <ModelEffortPicker
              models={props.models}
              model={props.model}
              modelLocked={props.modelLocked}
              onModelChange={props.onModelChange}
              onModelLockedClick={props.onModelLockedClick}
              effortLevels={props.effortLevels}
              effort={props.effort}
              effortAutoAvailable={props.effortAutoAvailable}
              runningEffort={props.runningEffort}
              effortLocked={props.effortLocked}
              onEffortChange={props.onEffortChange}
              busy={props.busy}
            />
            {props.fastModeAvailable && (
              <button
                type="button"
                className={`fast-toggle${props.fastMode ? ' on' : ''}`}
                title={fastModeTitle(props.model, props.fastMode)}
                onClick={() => props.onFastModeChange(!props.fastMode)}
              >
                <span className="fast-icon"><IconZap size={13} /></span>
                <span className="fast-label">Rápido</span>
              </button>
            )}
          </>
        }
      />
    </section>
  )
}
