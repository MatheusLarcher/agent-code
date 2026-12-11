/**
 * Os passos 1 (Conferir), 2 (Gerar) e 3 (Revisar prompt(s)) do diálogo "Enviar
 * para implementação" (HandoffDialog). Só apresentação: estado e ações vêm dele.
 */
import type { PlanningHandoffDto, PlanningHandoffSentDto, PlanningRoteiroDto } from '@shared/ipc'
import { IconSpinner } from '../components/Icons'
import { ModelPicker, type ModelPickerProps } from '../components/ModelPicker'
import { handoffEstimate, handoffEstimateDetail, handoffEstimateLabel } from './handoffEstimate'
import { firstLine, HandoffBlockers, OutsideHandoffs, PendingHandoffs, SentHandoffs } from './HandoffLists'
import type { HandoffIssue } from './handoffReadiness'
import { StaleBadge } from './HandoffStale'
import type { HandoffFastModeOption } from './useHandoffFastMode'

export interface Draft {
  /** O arquivo em _handoff/ com o texto `saved`. */
  name: string
  /** O texto como veio (do Manager ou do rascunho automático): base do "editado". */
  original: string
  /** O último texto gravado em _handoff/: só o que difere dele é gravado de novo. */
  saved: string
  text: string
  /** As etapas que o prompt declarou (do .meta.json): o editado as herda. Ausente = nenhuma. */
  etapas?: string[]
}

export const draftOf = (name: string, content: string, etapas?: readonly string[]): Draft => ({
  name,
  original: content,
  saved: content,
  text: content,
  ...(etapas?.length ? { etapas: [...etapas] } : {})
})

/** O rascunho de um prompt de _handoff/, com as etapas que ele declarou. */
export const draftFrom = (h: PlanningHandoffDto): Draft => draftOf(h.name, h.content, h.etapas)

export type HandoffWork = null | 'ask' | 'draft' | 'send' | 'mark'

export type HandoffStep = 'review' | 'waiting' | 'prompts'

const STEPS: { id: HandoffStep; label: string }[] = [
  { id: 'review', label: 'Conferir' },
  { id: 'waiting', label: 'Gerar' },
  { id: 'prompts', label: 'Revisar prompt(s)' }
]

export function HandoffHeader(props: { titulo: string; step: HandoffStep }): JSX.Element {
  const stepIndex = STEPS.findIndex((s) => s.id === props.step)
  return (
    <header className="pl-handoff-head">
      <span className="pl-handoff-eyebrow">Planejamento · {props.titulo}</span>
      <h3 className="modal-title" id="pl-handoff-title">
        Enviar para implementação
      </h3>
      <ol className="pl-handoff-steps" aria-label="Passos">
        {STEPS.map((s, i) => (
          <li key={s.id} className={i === stepIndex ? 'on' : i < stepIndex ? 'done' : ''} aria-current={i === stepIndex ? 'step' : undefined}>
            <span className="pl-handoff-step-n">{i + 1}</span>
            {s.label}
          </li>
        ))}
      </ol>
    </header>
  )
}

/** Passo 1 (Conferir): bloqueios, avisos, o que está a enviar e o que já foi. */
export function ReviewStep(props: {
  managerBusy: boolean
  blockers: readonly HandoffIssue[]
  warnings: readonly HandoffIssue[]
  override: boolean
  onOverride: (v: boolean) => void
  pending: readonly PlanningHandoffDto[]
  sent: readonly PlanningHandoffSentDto[]
  conversationExists: (id: string) => boolean
  onOpenConversation: (id: string) => void
  working: HandoffWork
  /** Há prompts a enviar ou em revisão: "Revisar" é o botão principal. */
  hasPending: boolean
  reviewCount: number
  onMarkSent: (name: string) => void
  onClose: () => void
  onAutoDraft: () => void
  onAskManager: () => void
  onReviewPending: () => void
  /** Os prompts antigos (selo "desatualizado"). */
  stale?: ReadonlySet<string>
  /** Os já enviados que dá para mandar de novo, e a ação (ver HandoffTarget). */
  resendable?: ReadonlySet<string>
  onResend?: (names: string[]) => void
}): JSX.Element {
  const { blockers, warnings, working } = props
  const blocked = blockers.length > 0 && !props.override
  // Na ordem do envio (a dos nomes), como a lista de enviados.
  const resendAll = [...(props.resendable ?? [])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  return (
    <>
      <p className="modal-message">
        O plano vira o prompt de uma conversa <b>nova</b> de implementação neste projeto. Confira antes de gerar.
      </p>
      {props.managerBusy && (
        <div className="pl-handoff-wait" role="status">
          <IconSpinner className="spinner" size={15} />
          <div>
            <strong>O Agent Manager está trabalhando.</strong>
            <span>O que ele gravar em _handoff/ aparece aqui assim que ficar pronto.</span>
          </div>
        </div>
      )}
      <HandoffBlockers blockers={blockers} override={props.override} onOverride={props.onOverride} />
      {warnings.length > 0 && (
        <section className="pl-handoff-issues warn" aria-label="Avisos">
          <h4>Avisos</h4>
          <ul>
            {warnings.map((i) => (
              <li key={`${i.kind}:${i.ref ?? ''}`}>{i.text}</li>
            ))}
          </ul>
        </section>
      )}
      {blockers.length === 0 && warnings.length === 0 && (
        <div className="pl-handoff-ok" role="status">
          Tudo certo: nenhuma ambiguidade aberta, e todas as etapas estão concluídas e com cards.
        </div>
      )}
      <PendingHandoffs pending={props.pending} disabled={working !== null} onMarkSent={props.onMarkSent} stale={props.stale} />
      <SentHandoffs
        sent={props.sent}
        conversationExists={props.conversationExists}
        onOpenConversation={props.onOpenConversation}
        resendable={props.resendable}
        onResend={props.onResend}
        disabled={working !== null}
      />
      <div className="modal-actions">
        <button type="button" className="btn ghost" onClick={props.onClose}>
          Cancelar
        </button>
        <span className="pl-handoff-spacer" />
        <button type="button" className="btn" disabled={blocked || working !== null} onClick={props.onAutoDraft}>
          {working === 'draft' ? 'Gravando…' : 'Usar rascunho automático'}
        </button>
        {props.hasPending ? (
          <>
            <button type="button" className="btn" disabled={blocked || working !== null} onClick={props.onAskManager}>
              Gerar de novo com o Agent Manager
            </button>
            <button type="button" className="btn primary" disabled={working !== null} onClick={props.onReviewPending}>
              {props.reviewCount > 1 ? `Revisar ${props.reviewCount} prompts` : 'Revisar prompt'}
            </button>
          </>
        ) : resendAll.length > 0 && props.onResend ? (
          <>
            <button type="button" className="btn" disabled={blocked || working !== null} onClick={props.onAskManager}>
              Pedir ao Agent Manager
            </button>
            <button type="button" className="btn primary" disabled={working !== null} onClick={() => props.onResend?.(resendAll)}>
              {resendAll.length > 1 ? `Enviar os ${resendAll.length} de novo` : 'Enviar de novo'}
            </button>
          </>
        ) : (
          <button type="button" className="btn primary" disabled={blocked || working !== null} onClick={props.onAskManager}>
            Pedir ao Agent Manager
          </button>
        )}
      </div>
    </>
  )
}

export function WaitingStep(props: {
  found: readonly PlanningHandoffDto[]
  managerBusy: boolean
  working: HandoffWork
  onCancel: () => void
  onAutoDraft: () => void
  onReview: () => void
}): JSX.Element {
  const { found, managerBusy, working } = props
  return (
    <>
      <div className="pl-handoff-wait" role="status">
        {managerBusy && <IconSpinner className="spinner" size={15} />}
        <div>
          <strong>
            {found.length === 0
              ? 'Esperando o Agent Manager gravar o(s) prompt(s)…'
              : found.length === 1
                ? '1 prompt novo em _handoff/'
                : `${found.length} prompts novos em _handoff/`}
          </strong>
          <span>
            O pedido foi para a conversa de planejamento.{' '}
            {managerBusy ? 'O Agent Manager está trabalhando.' : 'O Agent Manager não está num turno agora.'}
          </span>
        </div>
      </div>
      {found.length > 0 && (
        <ul className="pl-handoff-files">
          {found.map((h) => (
            <li key={h.name}>
              <code>_handoff/{h.name}</code>
              <span>{firstLine(h.content)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="modal-actions">
        <button type="button" className="btn ghost" onClick={props.onCancel}>
          Cancelar
        </button>
        <span className="pl-handoff-spacer" />
        <button type="button" className="btn" disabled={working !== null} onClick={props.onAutoDraft}>
          {working === 'draft' ? 'Gravando…' : 'Usar rascunho automático'}
        </button>
        <button type="button" className="btn primary" disabled={found.length === 0} onClick={props.onReview}>
          {found.length > 1 ? `Revisar ${found.length} prompts` : 'Revisar prompt'}
        </button>
      </div>
    </>
  )
}

export function PromptsStep(props: {
  drafts: readonly Draft[]
  /** As etapas do roteiro ATUAL do plano aberto: a base do total estimado de cada prompt. */
  roteiro: PlanningRoteiroDto['etapas']
  outside: readonly PlanningHandoffDto[]
  blockers: readonly HandoffIssue[]
  override: boolean
  onOverride: (v: boolean) => void
  working: HandoffWork
  onText: (index: number, text: string) => void
  onRemove: (name: string) => void
  onMarkSent: (name: string) => void
  onInclude: (h: PlanningHandoffDto) => void
  onCheckPlan: () => void
  onAskManager: () => void
  onSend: () => void
  /** Os prompts antigos: incluídos de propósito, continuam com o selo. */
  stale?: ReadonlySet<string>
  /** A opção de Fast mode da implementação ("Leitura guiada" ligada); ausente, não aparece. */
  fastMode?: HandoffFastModeOption | null
  /** O seletor de modelo e esforço da implementação (o do chat); ausente, não aparece. */
  modelPicker?: ModelPickerProps | null
}): JSX.Element {
  const { drafts, working, fastMode } = props
  const blocked = props.blockers.length > 0 && !props.override
  return (
    <>
      <p className="modal-message">
        É isto que a conversa de implementação vai receber{drafts.length > 1 ? ', um prompt por mensagem, na ordem' : ''}.
        Prompt editado é gravado como um arquivo novo em <code>_handoff/</code> antes do envio.
      </p>
      <HandoffBlockers blockers={props.blockers} override={props.override} onOverride={props.onOverride} />
      <div className="pl-handoff-prompts">
        {drafts.map((d, i) => {
          const est = handoffEstimate(d.etapas, props.roteiro)
          return (
            <section className="pl-handoff-prompt" key={d.name}>
              <div className="pl-handoff-prompt-head">
                <span className="pl-handoff-prompt-n">
                  Prompt {i + 1} de {drafts.length}
                </span>
                <code>{d.name}</code>
                {props.stale?.has(d.name) && <StaleBadge />}
                {d.text !== d.original && <span className="pl-handoff-badge">editado</span>}
                {i > 0 && <span className="pl-handoff-queue">entra na fila</span>}
                <span
                  className={`pl-handoff-estimate${est ? '' : ' none'}`}
                  data-testid={`estimativa-${i + 1}`}
                  title={handoffEstimateDetail(est)}
                >
                  {handoffEstimateLabel(est)}
                </span>
                <span className="pl-handoff-spacer" />
                <button
                  type="button"
                  className="btn ghost small"
                  disabled={working !== null}
                  title="Só deste envio: o arquivo continua em _handoff/, a enviar"
                  onClick={() => props.onRemove(d.name)}
                >
                  Tirar deste envio
                </button>
                <button
                  type="button"
                  className="btn ghost small"
                  disabled={working !== null}
                  title="Registra em _handoff/enviados.json que este prompt já foi enviado"
                  onClick={() => props.onMarkSent(d.name)}
                >
                  Marcar como já enviado
                </button>
              </div>
              <textarea
                aria-label={`Prompt ${i + 1}`}
                value={d.text}
                spellCheck={false}
                rows={drafts.length > 1 ? 9 : 16}
                onChange={(e) => props.onText(i, e.target.value)}
              />
              {!d.text.trim() && <span className="pl-handoff-empty">Prompt vazio não é enviado — escreva algo ou volte.</span>}
            </section>
          )
        })}
        <OutsideHandoffs outside={props.outside} disabled={working !== null} onInclude={props.onInclude} stale={props.stale} />
      </div>
      {fastMode && (
        <label
          className="pl-handoff-fast"
          data-tip={fastMode.available ? undefined : 'O modelo escolhido para a implementação não tem Fast mode.'}
        >
          <input
            type="checkbox"
            checked={fastMode.on}
            disabled={!fastMode.available || working !== null}
            onChange={(e) => fastMode.onChange(e.target.checked)}
          />
          <span>
            <strong>Fast mode</strong> na implementação — mesmo modelo e esforço, respostas mais rápidas; o uso custa
            mais.
          </span>
        </label>
      )}
      <div className="modal-actions pl-handoff-actions">
        <button type="button" className="btn ghost" disabled={working === 'send'} onClick={props.onCheckPlan}>
          Conferir o plano
        </button>
        <button type="button" className="btn" disabled={blocked || working !== null} onClick={props.onAskManager}>
          Gerar de novo com o Agent Manager
        </button>
        <span className="pl-handoff-spacer" />
        {/* Seletor + Enviar descem juntos para a linha de baixo quando não cabem. */}
        <div className="pl-handoff-send">
          {props.modelPicker && (
            <div className="pl-handoff-model" role="group" aria-label="Modelo da implementação">
              <ModelPicker {...props.modelPicker} busy={false} />
            </div>
          )}
          <button
            type="button"
            className="btn primary"
            disabled={blocked || working !== null || drafts.length === 0 || drafts.some((d) => !d.text.trim())}
            onClick={props.onSend}
          >
            {working === 'send' ? 'Enviando…' : 'Enviar para implementação'}
          </button>
        </div>
      </div>
    </>
  )
}
