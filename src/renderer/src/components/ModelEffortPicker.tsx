/**
 * Modelo e esforço num seletor só: um botão compacto ("Sonnet 5.5 │ Alto") que
 * abre um painel para cima com a lista de modelos em cima e a escada de
 * esforço embaixo. Tudo personalizado (nada de `<select>` nem `<input
 * type="range">` nativos): teclado (setas, Home/End, Enter, Espaço, Escape e
 * busca por letra na lista; setas na escada) e leitor de tela (listbox +
 * option; radiogroup + radio). O painel fica sempre no DOM, escondido com
 * `hidden` quando fechado. Serve o chat principal, o Agent Manager e o
 * monitor do Escritório (via ModelPicker).
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { isAutoEffort } from '@shared/ipc'
import { EFFORT_LABELS } from '../effortOptions'
import { AUTO_EFFORT_HINT, clampedPosition, effortPositions, effortShortLabel } from './EffortPicker'
import { IconCheck, IconChevronDown, IconHelp } from './Icons'
import './modelEffortPicker.css'

export interface ModelPickerProps {
  models: { id: string; label: string }[]
  model: string
  /** Sem conversa: o seletor fica clicável só para explicar (onModelLockedClick). */
  modelLocked: boolean
  onModelChange: (id: string) => void
  onModelLockedClick: () => void
  /** Os níveis concretos do modelo; vazio (Ollama) esconde o esforço. */
  effortLevels: { value: string; label: string }[]
  effort: string
  /** TypeSafe configurado: oferece a posição Automático. Sem ele a posição só
   *  aparece se já for o valor gravado — nada troca a escolha salva sozinho. */
  effortAutoAvailable?: boolean
  /** O esforço que o decisor escolheu no último turno, com o valor em Automático. */
  runningEffort?: string
  effortLocked: boolean
  onEffortChange: (level: string) => void
  /** A conversa está trabalhando: a troca vale a partir da próxima mensagem. */
  busy?: boolean
}

/** Janela da busca por letra: teclas com até esse intervalo somam na mesma busca. */
const TYPE_AHEAD_MS = 600

const EFFORT_HELP =
  "Controla o quanto o modelo 'pensa' antes de responder: mais esforço tende a ser mais preciso, porém mais lento e mais caro."
const EFFORT_LOCKED = 'Selecione uma conversa para trocar o esforço.'

function triggerTip(p: ModelPickerProps, hasEffort: boolean): string {
  if (p.modelLocked) return 'Selecione uma conversa para trocar o modelo.'
  if (p.busy) {
    return hasEffort
      ? 'Muda a partir da próxima mensagem da fila (a tarefa atual continua no modelo e no esforço atuais).'
      : 'Muda a partir da próxima mensagem da fila (a tarefa atual continua no modelo atual).'
  }
  return hasEffort ? 'Modelo e esforço desta conversa' : 'Modelo usado nesta conversa'
}

export function ModelEffortPicker(props: ModelPickerProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const stepRefs = useRef<(HTMLButtonElement | null)[]>([])
  const typed = useRef({ text: '', at: 0 })
  const idBase = useRef(`mep-${Math.random().toString(36).slice(2, 8)}`).current

  const found = props.models.findIndex((m) => m.id === props.model)
  // Fora da lista: mostra o primeiro, como o <select> nativo fazia.
  const selected = found >= 0 ? found : 0
  const current = props.models[selected]

  const hasEffort = props.effortLevels.length > 0
  const positions = effortPositions(props.effortLevels, props.effortAutoAvailable === true || isAutoEffort(props.effort))
  const foundEffort = positions.findIndex((p) => p.value === props.effort)
  const idx = Math.max(0, foundEffort >= 0 ? foundEffort : clampedPosition(positions, props.effort))
  const effortNow = positions[idx]
  const auto = !!effortNow && isAutoEffort(effortNow.value)
  const short = effortShortLabel(effortNow, props.runningEffort)
  const levelStart = positions.length > 0 && isAutoEffort(positions[0].value) ? 1 : 0

  useEffect(() => {
    if (!open) return
    listRef.current?.focus()
    const close = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  useEffect(() => {
    if (!open) return
    const item = listRef.current?.querySelector(`#${idBase}-${active}`)
    if (item && typeof item.scrollIntoView === 'function') item.scrollIntoView({ block: 'nearest' })
  }, [open, active, idBase])

  const openPanel = (): void => {
    if (props.modelLocked) {
      props.onModelLockedClick()
      return
    }
    setActive(selected)
    setOpen(true)
  }
  const close = (refocus: boolean): void => {
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }
  // O painel continua aberto depois de escolher o modelo: o esforço está logo
  // abaixo. Fecha com Escape, clique fora ou o foco saindo dele.
  const chooseModel = (i: number): void => {
    const m = props.models[i]
    if (m && m.id !== props.model && !props.modelLocked) props.onModelChange(m.id)
  }
  const chooseEffort = (i: number, focus: boolean): void => {
    const p = positions[i]
    if (!p) return
    if (focus) stepRefs.current[i]?.focus()
    if (p.value !== props.effort && !props.effortLocked) props.onEffortChange(p.value)
  }
  // Busca por letra em andamento (última tecla há até 600 ms): aí o espaço entra
  // na busca ("Opus 5" → "opus 5") em vez de escolher.
  const typing = (): boolean => typed.current.text !== '' && Date.now() - typed.current.at <= TYPE_AHEAD_MS
  const typeAhead = (key: string): void => {
    const now = Date.now()
    typed.current = { text: (now - typed.current.at > TYPE_AHEAD_MS ? '' : typed.current.text) + key.toLowerCase(), at: now }
    const hit = props.models.findIndex((m) => m.label.toLowerCase().startsWith(typed.current.text))
    if (hit >= 0) setActive(hit)
  }

  const onListKey = (e: KeyboardEvent<HTMLUListElement>): void => {
    const last = props.models.length - 1
    if (e.key === 'ArrowDown') setActive((a) => Math.min(last, a + 1))
    else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1))
    else if (e.key === 'Home') setActive(0)
    else if (e.key === 'End') setActive(last)
    else if (e.key === ' ' && typing()) typeAhead(' ')
    else if (e.key === 'Enter' || e.key === ' ') chooseModel(active)
    else if (e.key.length === 1) typeAhead(e.key)
    else return
    e.preventDefault()
  }
  const onStepsKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const last = positions.length - 1
    let next = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = Math.min(last, idx + 1)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = Math.max(0, idx - 1)
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = last
    else return
    e.preventDefault()
    chooseEffort(next, true)
  }

  return (
    <div
      className="model-effort-picker"
      ref={rootRef}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return
        e.stopPropagation()
        e.preventDefault()
        close(true)
      }}
      onBlur={(e) => {
        // O foco saiu do seletor (Tab adiante, clique em outro campo): fecha.
        const to = e.relatedTarget as Node | null
        if (open && to && !rootRef.current?.contains(to)) setOpen(false)
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={`model-select${props.modelLocked ? ' locked' : ''}`}
        data-value={current?.id ?? ''}
        aria-label={`Modelo: ${current?.label ?? ''}${hasEffort ? ` · Esforço: ${short}` : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${idBase}-pop`}
        aria-disabled={props.modelLocked}
        data-tip={triggerTip(props, hasEffort)}
        onClick={() => (open ? close(false) : openPanel())}
        onKeyDown={(e) => {
          if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault()
            openPanel()
          }
        }}
      >
        <span className="model-select-label">{current?.label ?? ''}</span>
        {hasEffort && <span className="mep-effort">{short}</span>}
        <IconChevronDown size={12} className="model-select-chevron" aria-hidden="true" />
      </button>

      <div id={`${idBase}-pop`} className="mep-pop" role="dialog" aria-label="Modelo e esforço" hidden={!open}>
        <div className="mep-eyebrow" aria-hidden="true">
          Modelo
        </div>
        <ul
          ref={listRef}
          className="mep-list"
          role="listbox"
          aria-label="Modelo"
          tabIndex={-1}
          aria-activedescendant={open ? `${idBase}-${active}` : undefined}
          onKeyDown={onListKey}
        >
          {props.models.map((m, i) => (
            <li
              key={m.id}
              id={`${idBase}-${i}`}
              role="option"
              data-value={m.id}
              aria-selected={i === selected}
              className={`mep-option${i === active ? ' active' : ''}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setActive(i)
                chooseModel(i)
              }}
            >
              <span>{m.label}</span>
              {i === selected && <IconCheck size={13} aria-hidden="true" />}
            </li>
          ))}
        </ul>

        {hasEffort && (
          <div className={`effort-picker mep-effort-block${props.effortLocked ? ' locked' : ''}`}>
            <div className="mep-eyebrow mep-effort-head">
              <span>Esforço</span>
              <span className="mep-effort-now">
                <strong>{effortNow?.label ?? ''}</strong>
                {auto && props.runningEffort && (
                  <span className="effort-running"> · em uso: {EFFORT_LABELS[props.runningEffort] ?? props.runningEffort}</span>
                )}
              </span>
              <span className="effort-help" data-tip={EFFORT_HELP} aria-label={EFFORT_HELP} role="img">
                <IconHelp size={13} aria-hidden="true" />
              </span>
            </div>
            <div
              className="mep-steps"
              role="radiogroup"
              aria-label="Esforço"
              aria-disabled={props.effortLocked}
              data-tip={props.effortLocked ? EFFORT_LOCKED : undefined}
              onKeyDown={onStepsKey}
            >
              {positions.map((p, i) => {
                const isAuto = isAutoEffort(p.value)
                // A escada sobe da esquerda para a direita, como a seta da marca:
                // cheia até o nível escolhido.
                const rank = i - levelStart + 1
                const total = positions.length - levelStart
                const lit = !auto && !isAuto && i <= idx
                return (
                  <button
                    key={p.value}
                    ref={(el) => {
                      stepRefs.current[i] = el
                    }}
                    type="button"
                    role="radio"
                    aria-checked={i === idx}
                    aria-label={p.label}
                    tabIndex={i === idx ? 0 : -1}
                    className={`mep-step${isAuto ? ' auto' : ''}${lit ? ' lit' : ''}${i === idx ? ' on' : ''}`}
                    data-tip={isAuto ? undefined : p.label}
                    onClick={() => chooseEffort(i, false)}
                  >
                    {isAuto ? (
                      'Auto'
                    ) : (
                      <span className="mep-bar" style={{ height: `${Math.round(30 + (70 * rank) / Math.max(1, total))}%` }} />
                    )}
                  </button>
                )
              })}
            </div>
            <div className="mep-scale" aria-hidden="true">
              <span>Mais rápido</span>
              <span>Mais inteligente</span>
            </div>
            {auto && (
              <p className="effort-auto-hint" role="note">
                {AUTO_EFFORT_HINT}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
