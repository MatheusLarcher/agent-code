/**
 * Uma resposta do agente no chat resumido (chatSteps.ts): o texto dele (o
 * ChatRow de sempre — Markdown, Baixar, Ouvir, hora, "Comentar") e, embaixo, a
 * linha de passos daquela resposta, recolhida (ChatStepLine: chevron, ícone,
 * pílulas com contadores e o resumo). O clique abre ali os cartões (ToolCard,
 * via ChatRow, com o "✓ N" colado ao texto) e o pensamento; outro clique fecha.
 * O aberto/fechado é guardado pelo id da resposta (useStepOpen).
 *
 * Cada subagente chamado na resposta (Task/Agent) vem depois, como item filho
 * (ChatSubagent.tsx): a chamada sai da linha de passos e vira o robozinho no
 * trilho, que abre as ações do subagente.
 *
 * No trilho do turno (chatLook.css): a 1ª resposta depois do pedido mostra o
 * avatar ✦; as outras, um ponto no trilho. Resposta que chegou ao vivo entra
 * com um "pop" e os contadores sobem (chatAnim); o histórico não anima.
 *
 * Em memo: só redesenha quando a própria resposta muda (texto, ferramenta nova
 * ou resultado, estado de "rodando") ou o contexto — o pedaço novo do texto em
 * andamento não redesenha as outras respostas.
 */
import { memo, useContext, useMemo } from 'react'
import { useFreshOnce } from '../chatAnim'
import { UiContext } from '../ui/UiProvider'
import { createdPlanFile, PlanFileLink } from '../planning/PlanFileLink'
import type { UIMessage } from '../types'
import { ChatRow, rowKey, type ChatRowContext } from './ChatRows'
import { ChatMemoryPreview, useAbrirMemoria, useMemoryPreviewReader } from './ChatMemoryPreview'
import { ChatStepLine } from './ChatStepLine'
import { savedMemories } from './memorySaved'
import { MemorySavedNote } from './MemorySavedNote'
import { ChatSubagentRow } from './ChatSubagent'
import { sameStep, stepActivity, stepFallback, stepHasLine, type ChatStep } from './chatSteps'
import { stepIcon, stepPills } from './stepPills'
import { useStepOpen } from './useStepOpen'
import '../central/centralFeed.css'
import './chatStep.css'

function CreatedPlanFiles({ tools, planDir }: { tools: UIMessage[]; planDir: ChatRowContext['planDir'] }): JSX.Element | null {
  if (!planDir) return null
  const paths = tools.flatMap((m) => {
    const created = m.kind === 'tool-use' ? createdPlanFile(m.name, m.input, m.result, planDir) : null
    return created ? [created] : []
  })
  return paths.length ? <>{paths.map((p) => <PlanFileLink key={p} path={p} />)}</> : null
}

/** O que a resposta gravou na memória: o selo, com a amostra no hover e o botão da pasta. */
function SavedMemories({ tools, animate }: { tools: UIMessage[]; animate: boolean }): JSX.Element | null {
  const items = useMemo(() => savedMemories(tools), [tools])
  const read = useMemoryPreviewReader()
  const abrir = useAbrirMemoria()
  const notify = useContext(UiContext)?.notify
  const reveal = async (memory: string): Promise<void> => {
    try {
      const r = await window.api.revealFile({ mode: 'folder', memory })
      if (!r.ok) notify?.('aviso', r.message)
    } catch {
      notify?.('erro', 'Não foi possível mostrar a memória na pasta. Tente novamente.')
    }
  }
  return <MemorySavedNote items={items} animate={animate} onReveal={(p) => void reveal(p)}
    wrapName={(relPath, label) => <ChatMemoryPreview relPath={relPath} read={read} onOpen={abrir ? () => abrir(relPath) : undefined}>{label}</ChatMemoryPreview>} />
}

function StepBody({ step, ctx, animate }: { step: ChatStep<UIMessage>; ctx: ChatRowContext; animate: boolean }): JSX.Element {
  const [open, toggle] = useStepOpen(step.id)
  const activity = useMemo(() => stepActivity(step), [step])
  const pills = useMemo(() => stepPills(step.tools), [step])
  const fallback = step.running ? '' : stepFallback(activity, step.tools.length, step.items.length - step.tools.length)
  // Os cartões abertos aqui dentro trocam o "done" pelo "✓ N" colado ao texto.
  const inner = useMemo<ChatRowContext>(() => ({ ...ctx, inStep: true }), [ctx])
  return (
    <>
      <ChatStepLine
        activity={activity}
        pills={pills}
        icon={stepIcon(pills)}
        running={step.running}
        live={!!ctx.liveLine}
        open={open}
        onToggle={toggle}
        fallback={fallback}
        animate={animate}
      />
      {/* Planejamento: o "Abrir" do arquivo criado no plano fica à vista mesmo recolhido (aberto, vai com o cartão). */}
      {!open && <CreatedPlanFiles tools={step.tools} planDir={ctx.planDir} />}
      <SavedMemories tools={step.tools} animate={animate} />
      {open && (
        <div className="central-tools">
          {step.items.map((m, i) => (
            <ChatRow key={rowKey(m, i)} m={m} ctx={inner} />
          ))}
        </div>
      )}
    </>
  )
}

/** A resposta sem as chamadas Task/Agent que viraram filho: elas aparecem como subagente, não na linha de passos. */
function withoutSubagentCalls(step: ChatStep<UIMessage>): ChatStep<UIMessage> {
  if (!step.subagents?.length) return step
  const calls = new Set<UIMessage>(step.subagents.map((s) => s.call))
  return { ...step, items: step.items.filter((m) => !calls.has(m)), tools: step.tools.filter((m) => !calls.has(m)) }
}

export const ChatStepRow = memo(
  function ChatStepRow({ step, ctx }: { step: ChatStep<UIMessage>; ctx: ChatRowContext }): JSX.Element {
    const fresh = useFreshOnce(step.id, 'step')
    const own = useMemo(() => withoutSubagentCalls(step), [step])
    return (
      <div
        className={`chat-step${step.final ? ' final' : ''}${step.running ? ' running' : ''}${fresh ? ' ca-pop' : ''}`}
        data-step-id={step.id}
      >
        {step.text && <ChatRow m={step.text} ctx={ctx} />}
        {stepHasLine(own) && <StepBody step={own} ctx={ctx} animate={fresh} />}
        {step.subagents?.map((s) => <ChatSubagentRow key={rowKey(s.call, 0)} sub={s} ctx={ctx} />)}
      </div>
    )
  },
  (a, b) => a.ctx === b.ctx && sameStep(a.step, b.step)
)
