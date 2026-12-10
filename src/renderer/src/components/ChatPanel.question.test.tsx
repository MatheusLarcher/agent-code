import { createRef, type ComponentProps } from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import type { QuestionCardEvent } from '@shared/ipc'
import { ChatPanel } from './ChatPanel'
import { UiProvider } from '../ui/UiProvider'
import { openSteps } from './chatStepsTestkit'
import { QuestionCardsContext, type QuestionCardsApi } from './QuestionNote'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// jsdom não implementa scrollIntoView — o MessageList chama isso ao montar.
Element.prototype.scrollIntoView = vi.fn()

function renderPanel(overrides: Partial<ComponentProps<typeof ChatPanel>> = {}, api: QuestionCardsApi | null = null) {
  return render(
    <UiProvider>
    <QuestionCardsContext.Provider value={api}>
    <ChatPanel
      messages={[]}
      hasActive={true}
      busy={false}
      windowsControlEnabled={false}
      onDisableWindowsControl={() => {}}
      tokens={{ context: 0, output: 0, cost: 0 }}
      chips={[]}
      onChipsConsumed={() => {}}
      onSend={() => {}}
      onInterrupt={() => {}}
      onRetry={() => {}}
      composerRef={createRef()}
      projects={[]}
      projectRoot={null}
      convId="c1"
      draft=""
      onDraftChange={() => {}}
      projectMissing={false}
      projectMissingMsg=""
      queued={[]}
      onDeleteQueued={() => {}}
      onRetryRecovery={() => {}}
      onCancelRecovery={() => {}}
      runningSince={null}
      lastDurationMs={null}
      tts={{ speakingId: null, onToggleSpeak: () => {} }}
      models={[]}
      model="claude-opus-4-8"
      runningModel="claude-opus-4-8"
      modelLocked={false}
      onModelChange={() => {}}
      onModelLockedClick={() => {}}
      effortLevels={[]}
      effort="medium"
      effortLocked={false}
      onEffortChange={() => {}}
      fastModeAvailable={false}
      fastMode={false}
      onFastModeChange={() => {}}
      {...overrides}
    />
    </QuestionCardsContext.Provider>
    </UiProvider>
  )
}

const card: QuestionCardEvent = {
  kind: 'question',
  id: 'p1',
  estado: 'aberta',
  deadline: Date.now() + 60_000,
  questions: [{ header: 'Banco', question: 'Qual banco usar?', multiSelect: false, options: [{ label: 'Postgres', description: '' }, { label: 'SQLite', description: 'arquivo local' }] }]
}

const apiOf = (live = true): QuestionCardsApi & { answer: ReturnType<typeof vi.fn> } => ({
  isLive: () => live,
  answer: vi.fn(() => Promise.resolve()),
  cancel: vi.fn(() => Promise.resolve()),
  activity: vi.fn(),
  onError: vi.fn()
})

describe('ChatPanel — a pergunta é um cartão no chat, sem modal', () => {
  it('o cartão aberto aparece no histórico e responde pelo App; nenhum modal cobre a tela', () => {
    const api = apiOf()
    renderPanel({ messages: [{ kind: 'user', id: 'u1', text: 'faz' }, card] }, api)
    expect(document.querySelector('.modal-overlay')).toBeNull()
    expect(document.querySelector('.qcard[data-question-id="p1"]')).toBeTruthy()
    fireEvent.click(screen.getByText('SQLite'))
    fireEvent.click(screen.getByText('Responder'))
    expect(api.answer).toHaveBeenCalledWith('c1', expect.objectContaining({ id: 'p1' }), [{ header: 'Banco', question: 'Qual banco usar?', selected: ['SQLite'] }])
  })

  it('respondido, fica no histórico com o que foi escolhido', () => {
    renderPanel({ messages: [{ ...card, estado: 'respondida', answers: [{ header: 'Banco', question: 'Qual banco usar?', selected: ['Postgres'] }] }] }, apiOf(false))
    expect(screen.getByText('Respondida')).toBeTruthy()
    expect(screen.getByText('Postgres')).toBeTruthy()
    expect(screen.queryByText('Responder')).toBeNull()
  })

  it('pergunta aberta fora da vista: o aviso leva até ela; na tela, o aviso some', () => {
    let notify: IntersectionObserverCallback = () => {}
    const observed: Element[] = []
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: IntersectionObserverCallback) { notify = cb }
      observe(el: Element): void { observed.push(el) }
      disconnect(): void {}
    })
    vi.useFakeTimers()
    try {
      renderPanel({ messages: [card] }, apiOf())
      act(() => void vi.runAllTimers())
      expect(observed).toHaveLength(1)
      expect(screen.queryByText(/O agente fez uma pergunta/)).toBeNull()
      act(() => notify([{ target: observed[0], isIntersecting: false } as unknown as IntersectionObserverEntry], {} as IntersectionObserver))
      const jump = screen.getByText(/O agente fez uma pergunta — ver/)
      fireEvent.click(jump)
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: 'center' }))
      act(() => notify([{ target: observed[0], isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver))
      expect(screen.queryByText(/O agente fez uma pergunta/)).toBeNull()
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })
})
describe('ChatPanel - identidade estavel dos filhos do feed', () => {
  // O cartão de etapas saía daqui e disputava key com o feed; ele foi removido
  // (o Quadro assumiu esse papel), mas mensagens com ids repetidos continuam
  // chegando do SDK — é isso que este teste protege.
  it('nao colide keys quando mensagens com ids iguais coexistem', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    renderPanel({
      messages: [
        { kind: 'user', id: 'shared', text: 'Pergunta' },
        { kind: 'assistant-text', id: 'shared', text: 'Resposta', final: true },
        { kind: 'thinking', id: 'shared', text: 'Pensando' },
        { kind: 'tool-use', id: 'shared', name: 'Read', input: {}, parentToolUseId: null },
        { kind: 'system', sessionId: 'shared', model: 'claude-opus-4-8', cwd: '/proj', tools: [] },
        { kind: 'error', id: 'shared', text: 'Falha' }
      ]
    })

    // Pensamento e cartão ficam atrás da linha-resumo da resposta (chat resumido): abrir para contar.
    openSteps()
    const duplicateKeyWarnings = consoleError.mock.calls.filter((args) =>
      args.some((arg) => typeof arg === 'string' && arg.includes('same key'))
    )
    expect(duplicateKeyWarnings).toEqual([])
    expect(document.querySelectorAll('.msg.user')).toHaveLength(1)
    expect(document.querySelectorAll('.msg.assistant')).toHaveLength(1)
    expect(document.querySelectorAll('.tool-thinking')).toHaveLength(1)
    expect(document.querySelectorAll('.tool-card:not(.tool-thinking)')).toHaveLength(1)
    expect(document.querySelectorAll('.msg.system-note')).toHaveLength(1)
    expect(document.querySelectorAll('.msg.result-note.err')).toHaveLength(1)
  })
})
