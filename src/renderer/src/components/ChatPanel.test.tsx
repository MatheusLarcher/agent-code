import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRef, type ComponentProps, type ReactNode } from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, render, cleanup, screen, fireEvent, waitFor } from '@testing-library/react'
import { LIGADO, instalarApi } from '../suporte/faixa.testkit'
import { ChatPanel } from './ChatPanel'
import { ChatDisplayContext } from './chatDisplay'
import { ManagerChatFloat } from '../planning/ManagerChatFloat'
import { UiProvider } from '../ui/UiProvider'
import { pickModel } from './modelSelect.testing'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

// jsdom não implementa scrollIntoView — o MessageList chama isso ao montar.
Element.prototype.scrollIntoView = vi.fn()

function renderPanel(
  overrides: Partial<ComponentProps<typeof ChatPanel>> = {},
  wrap: (panel: ReactNode) => ReactNode = (panel) => panel
) {
  return render(
    <UiProvider>
      {wrap(
        <ChatPanel
          messages={[]}
          hasActive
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
          models={[
            { id: 'claude-opus-5-5', label: 'Opus 5.5' },
            { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' }
          ]}
          model="claude-opus-5-5"
          runningModel="claude-opus-5-5"
          modelLocked={false}
          onModelChange={() => {}}
          onModelLockedClick={() => {}}
          effortLevels={[
            { value: 'low', label: 'Baixo' },
            { value: 'high', label: 'Alto' }
          ]}
          effort="high"
          effortLocked={false}
          onEffortChange={() => {}}
          fastModeAvailable={false}
          fastMode={false}
          onFastModeChange={() => {}}
          {...overrides}
        />
      )}
    </UiProvider>
  )
}

it('abre e fecha contexto mantendo histórico e composer disponíveis', () => {
  renderPanel({ messages: [{ kind: 'user', id: 'u1', text: 'Pedido continua no histórico' }] })
  const toggle = screen.getByRole('button', { name: 'Detalhar contexto recebido' })
  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(screen.getByRole('region', { name: 'Contexto detalhado' })).toBeTruthy()
  expect(screen.getByText('Histórico de contexto indisponível neste dispositivo.')).toBeTruthy()
  expect(screen.getByText('Pedido continua no histórico')).toBeTruthy()
  expect(screen.getByRole('textbox')).toBeTruthy()
  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByRole('region', { name: 'Contexto detalhado' })).toBeNull()
  expect(screen.getByText('Pedido continua no histórico')).toBeTruthy()
})

it('faixa do Suporte Remoto: aparece na conversa normal e some no chat de planejamento', async () => {
  instalarApi(LIGADO)
  renderPanel()
  expect(await screen.findByRole('button', { name: 'Conectar a…' })).toBeTruthy()
  cleanup()
  instalarApi(LIGADO)
  renderPanel({}, (panel) => <ManagerChatFloat>{panel}</ManagerChatFloat>)
  await waitFor(() => expect(screen.getByPlaceholderText(/Mensagem para o Agent/i)).toBeTruthy())
  await act(async () => undefined)
  expect(document.querySelector('.suporte-faixa')).toBeNull()
  delete (window as unknown as { api?: unknown }).api
})

const consumo = (c: HTMLElement) => ({
  header: c.querySelector('.chat-header .token-meter'),
  last: c.querySelector('.last-usage-float'),
  windows: screen.queryByText('Controle do Windows ativo')
})

describe('ChatPanel — modo compacto (ChatDisplayContext)', () => {
  const withMessages = {
    messages: [{ kind: 'user' as const, id: 'u1', text: 'Oi' }],
    windowsControlEnabled: true,
    tokens: { context: 1200, output: 300, cost: 0.12, lastOutput: 40, lastCost: 0.01 }
  }

  it('sem o contexto (chat normal), mostra o consumo, a "Última resposta" e o aviso do Windows', () => {
    const { container } = renderPanel(withMessages)
    const seen = consumo(container)
    expect(seen.header).toBeTruthy()
    expect(seen.last).toBeTruthy()
    expect(seen.windows).toBeTruthy()
    expect(screen.getByText('↑ 300 saída')).toBeTruthy()
  })

  it('compacto: sem consumo nem aviso do Windows — a conversa e o composer ficam', () => {
    const { container } = renderPanel(withMessages, (panel) => (
      <ChatDisplayContext.Provider value={{ compact: true }}>{panel}</ChatDisplayContext.Provider>
    ))
    const seen = consumo(container)
    expect(container.querySelector('.chat-header')).toBeNull()
    expect(seen.header).toBeNull()
    expect(seen.last).toBeNull()
    expect(seen.windows).toBeNull()
    expect(screen.queryByText(/saída/)).toBeNull()
    expect(screen.getByText('Oi')).toBeTruthy()
    expect(screen.getByPlaceholderText(/Mensagem para o Agent/i)).toBeTruthy()
  })

  it('chat de planejamento maximizado (hideLastUsage): sem o quadro "Última resposta"; o resto fica', () => {
    const { container } = renderPanel(withMessages, (panel) => (
      <ChatDisplayContext.Provider value={{ compact: false, hideWindowsBanner: true, hideLastUsage: true }}>
        {panel}
      </ChatDisplayContext.Provider>
    ))
    const seen = consumo(container)
    expect(seen.last).toBeNull()
    expect(screen.queryByText('Última resposta')).toBeNull()
    expect(seen.header).toBeTruthy()
    expect(screen.getByText('Oi')).toBeTruthy()
  })

  it('contexto explícito com compact: false é o chat normal', () => {
    const { container } = renderPanel(withMessages, (panel) => (
      <ChatDisplayContext.Provider value={{ compact: false }}>{panel}</ChatDisplayContext.Provider>
    ))
    expect(classesOf(container.querySelector('.chat-panel'))).toEqual([
      'chat-header',
      'windows-control-banner aviso-controle-ancora',
      'message-list-wrap',
      'composer-bar',
      'composer'
    ])
    expect(container.querySelector('.composer-foot > .last-usage-float')).toBeTruthy()
  })

  it('no painel flutuante do planejamento: consumo só maximizado, sem "Última resposta" e sem aviso do Windows', () => {
    const { container } = renderPanel(withMessages, (panel) => <ManagerChatFloat>{panel}</ManagerChatFloat>)
    expect(consumo(container).header).toBeTruthy()
    expect(consumo(container).last).toBeNull()
    expect(consumo(container).windows).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Minimizar o chat do Agent Manager' }))
    expect(Object.values(consumo(container)).some(Boolean)).toBe(false)
    expect(screen.getByText('Oi')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Maximizar o chat do Agent Manager' }))
    expect(consumo(container).header).toBeTruthy()
    expect(consumo(container).windows).toBeNull()
  })
})

describe('ChatPanel — barra de controles da sessão', () => {
  it('modelo e esforço estão na barra; Econômico e Loop não existem mais', () => {
    const { container } = renderPanel()
    expect(container.querySelector('button.model-select')).toBeTruthy()
    expect(container.querySelector('.effort-picker')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Econômico/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Loop/ })).toBeNull()
  })

  it('trocar o modelo na barra chama onModelChange', () => {
    const onModelChange = vi.fn()
    const { container } = renderPanel({ onModelChange })
    expect(container.querySelector('.effort-picker')).toBeTruthy()
    const select = container.querySelector('button.model-select') as HTMLButtonElement
    pickModel(select, 'claude-sonnet-5-5')
    expect(onModelChange).toHaveBeenCalledWith('claude-sonnet-5-5')
    expect(screen.getByPlaceholderText(/Mensagem para o Agent/i)).toBeTruthy()
  })
})

const classesOf = (el: Element | null | undefined): string[] =>
  [...(el?.children ?? [])].map((c) => c.getAttribute('class') ?? c.tagName.toLowerCase())

describe('ChatPanel — coluna estreita sem mexer no chat em largura normal', () => {
  // A coluna estreita se resolve só em CSS (container query): a estrutura que o
  // chat normal renderiza tem de continuar exatamente a mesma.
  it('mantém a ordem e as classes do painel e da linha do composer', () => {
    const { container } = renderPanel({ messages: [{ kind: 'user', id: 'u1', text: 'Oi' }] })
    expect(classesOf(container.querySelector('.chat-panel'))).toEqual([
      'chat-header',
      'message-list-wrap',
      'composer-bar',
      'composer'
    ])
    // "Última resposta" (e o banco, quando há) e a dica de Enter moram abaixo da caixa.
    expect(classesOf(container.querySelector('.composer-foot'))).toEqual(['last-usage-float', 'composer-hint'])
    expect(container.querySelector('.composer-bar .last-usage-float')).toBeNull()
    expect(classesOf(container.querySelector('.composer-row'))).toEqual([
      'ref-wrap',
      'ref-btn',
      'ref-btn pick-btn',
      'mic-wrap',
      'composer-tools',
      'composer-input-wrap',
      'btn send'
    ])
    expect(classesOf(container.querySelector('.last-usage-float'))).toEqual([
      'last-usage-title',
      'tok in',
      'tok out',
      'tok cost'
    ])
  })

  it('o CSS só reorganiza o composer e o rodapé dentro do container "chat" abaixo de 560px', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/renderer/src/styles.css'), 'utf8')
    expect(css).toMatch(/\.chat-panel \{[^}]*container: chat \/ inline-size;/)
    const start = css.indexOf('@container chat (width < 560px) {')
    expect(start).toBeGreaterThan(-1)
    // O bloco fecha na primeira chave sem recuo (as regras de dentro são recuadas).
    const narrow = css.slice(start, css.indexOf('\n}', start))
    expect(narrow).toMatch(/\.last-usage-float \{[^}]*flex-wrap: nowrap;/)
    // O cartão (campo na 1ª linha, ferramentas na 2ª) vale em qualquer largura;
    // no estreito os seletores descem para uma linha inteira.
    expect(css).toMatch(/\.composer-row > \.composer-input-wrap \{ order: -1; flex: 1 0 100%;/)
    expect(css).toMatch(/\.composer-tools \{ flex-wrap: wrap; flex: 1 1 100%; order: 1;/)
  })
})

describe('ChatPanel — botão "agora" na fila', () => {
  const queued = [{ id: 'q1', text: 'usa a pasta X', thumbs: [] }]

  it('cada item da fila tem "agora", que manda aquela mensagem para a tarefa em andamento', () => {
    const onSendQueuedNow = vi.fn()
    const onDeleteQueued = vi.fn()
    renderPanel({ busy: true, queued, onSendQueuedNow, onDeleteQueued })
    fireEvent.click(screen.getByRole('button', { name: 'agora' }))
    expect(onSendQueuedNow).toHaveBeenCalledWith('q1')
    expect(onDeleteQueued).not.toHaveBeenCalled()
  })

  it('sem o callback, o item só tem o remover', () => {
    renderPanel({ busy: true, queued })
    expect(screen.queryByRole('button', { name: 'agora' })).toBeNull()
    expect(screen.getByTitle('Remover da fila')).toBeTruthy()
  })
})

describe('ChatPanel — faixa de trabalho', () => {
  it('limite com nova tentativa agendada: só o cartão da espera, sem "trabalhando" nem "Pensando"', () => {
    const recovery = { id: 'r', reason: 'limit' as const, scheduledAt: Date.now() + 60_000, attempt: 0, maxAttempts: 3, errorText: 'limit', messageId: null }
    renderPanel({ busy: true, recovery })
    expect(document.querySelector('.working-banner')).toBeNull()
    expect(screen.queryByText(/Pensando/)).toBeNull()
    expect(screen.getByText('Limite do Claude atingido')).toBeTruthy()
  })

  it('ocupado sem nada a avisar: sem faixa no topo — o "trabalhando" é a linha ao vivo do chat', () => {
    renderPanel({ busy: true })
    expect(document.querySelector('.working-banner')).toBeNull()
    expect(document.querySelector('.chat-live')).toBeTruthy()
  })

  it('nova tentativa da API: a faixa diz o motivo, o prazo e a contagem; "sem resposta" ainda vence', () => {
    const retry = { attempt: 3, maxRetries: 10, retryAt: Date.now() + 12_000, status: 529, error: 'overloaded' }
    const { unmount } = renderPanel({ busy: true, apiRetry: retry, compactingSince: Date.now() - 1000 })
    expect(document.querySelector('.working-banner')?.textContent).toMatch(/^API sobrecarregada · nova tentativa em 1[12] s \(3\/10\)$/)
    expect(document.querySelector('.working-loader.compacting')).toBeNull()
    unmount()
    renderPanel({ busy: true, apiRetry: retry, stalledSince: Date.now() - 65_000 })
    expect(document.querySelector('.working-banner')?.textContent).toMatch(/^Sem resposta há /)
  })

  it('compactando: a faixa e a linha ao vivo viram o aviso, com o loading no modo compactar', () => {
    renderPanel({ busy: true, compactingSince: Date.now() - 2000 })
    expect(document.querySelector('.working-banner')?.textContent).toBe('Agent está compactando a conversa')
    expect(document.querySelector('.working-loader.compacting')).toBeTruthy()
    const live = document.querySelector('.chat-live.compacting')!
    expect(live.querySelector('.chat-live-text')?.textContent).toBe('Compactando a conversa…')
    expect(live.querySelector('.chat-live-loader.compacting')).toBeTruthy()
  })

  it('esperando permissão/pergunta: a faixa e a linha ao vivo dizem isso, acima de "trabalhando" e da compactação', () => {
    const { unmount } = renderPanel({ busy: true, waitingOn: 'permission', compactingSince: Date.now() - 2000 })
    expect(document.querySelector('.working-banner')?.textContent).toBe('Agent aguarda sua permissão')
    expect(document.querySelector('.working-banner.stalled')).toBeNull()
    unmount()
    renderPanel({ busy: true, waitingOn: 'question' })
    expect(document.querySelector('.working-banner')?.textContent).toBe('Agent aguarda sua resposta')
    const live = document.querySelector('.chat-live.waiting')!
    expect(live.querySelector('.chat-live-text')?.textContent).toBe('Aguardando sua resposta…')
    expect(live.querySelector('.chat-live-signal')).toBeNull()
  })

  it('"sem resposta" e a nova tentativa ainda vencem a espera', () => {
    const { unmount } = renderPanel({ busy: true, waitingOn: 'permission', stalledSince: Date.now() - 65_000 })
    expect(document.querySelector('.working-banner')?.textContent).toMatch(/^Sem resposta há /)
    unmount()
    const retry = { attempt: 1, maxRetries: 10, retryAt: Date.now() + 12_000, status: 529, error: 'overloaded' }
    renderPanel({ busy: true, waitingOn: 'permission', apiRetry: retry })
    expect(document.querySelector('.working-banner')?.textContent).toMatch(/nova tentativa em/)
  })
})

describe('ChatPanel — sugestão do próximo prompt', () => {
  const chip = (text: string): HTMLElement | null => screen.queryByRole('button', { name: `Usar a sugestão: ${text}` })

  it('parada: o chip aparece; o clique põe o texto na caixa vazia, sem enviar, e avisa o App', () => {
    const onSend = vi.fn()
    const onUseSuggestion = vi.fn()
    renderPanel({ suggestion: 'Rode os testes', onUseSuggestion, onSend })
    fireEvent.click(chip('Rode os testes')!)
    expect(screen.getByRole('textbox').textContent).toBe('Rode os testes')
    expect(onUseSuggestion).toHaveBeenCalledTimes(1)
    expect(onSend).not.toHaveBeenCalled()
  })

  it('com texto na caixa, a sugestão entra no fim, depois de um espaço', () => {
    renderPanel({ suggestion: 'e rode os testes', draft: 'Revise o diff  ' })
    fireEvent.click(chip('e rode os testes')!)
    expect(screen.getByRole('textbox').textContent).toBe('Revise o diff e rode os testes')
  })

  it('com turno rodando, ou sem sugestão, o chip não aparece', () => {
    const { unmount } = renderPanel({ suggestion: 'Rode os testes', busy: true })
    expect(chip('Rode os testes')).toBeNull()
    unmount()
    renderPanel()
    expect(document.querySelector('.prompt-suggestion-chip')).toBeNull()
  })
})

describe('ChatPanel — "Iniciar questionário"', () => {
  it('só aparece com onQuestionnaire (chat do Agent Manager) e chama no clique, mesmo ocupado', () => {
    const { unmount } = renderPanel()
    expect(screen.queryByRole('button', { name: /Iniciar questionário/ })).toBeNull()
    unmount()
    const onQuestionnaire = vi.fn()
    renderPanel({ onQuestionnaire, busy: true })
    const btn = screen.getByRole('button', { name: /Iniciar questionário/ }) as HTMLButtonElement
    expect(btn.disabled).toBe(false) // ocupado: vai para a fila, não desabilita
    expect(btn.closest('.composer-bar')).toBeTruthy()
    fireEvent.click(btn)
    expect(onQuestionnaire).toHaveBeenCalledTimes(1)
  })
})
