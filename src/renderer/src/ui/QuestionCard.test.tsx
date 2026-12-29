import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react'
import type { QuestionCardEvent } from '@shared/ipc'
import { QuestionCard, type QuestionCardProps, type UseDictation } from './QuestionCard'

afterEach(cleanup)

const single = { header: 'Abordagem', question: 'Qual caminho seguir?', multiSelect: false, options: [{ label: 'A', description: 'Opção A' }, { label: 'B', description: 'Opção B' }] }
const multi = { header: 'Telas', question: 'Quais telas entram?', multiSelect: true, options: [{ label: 'Login', description: '' }, { label: 'Painel', description: '' }, { label: 'Relatório', description: '' }] }

function card(over: Partial<QuestionCardEvent> = {}): QuestionCardEvent {
  return { kind: 'question', id: 'req1', estado: 'aberta', questions: [single], deadline: Date.now() + 60_000, ...over }
}

function renderCard(over: Partial<QuestionCardProps> = {}) {
  const props: QuestionCardProps = { card: card(), live: true, onAnswer: vi.fn(), onCancel: vi.fn(), onActivity: vi.fn(), ...over }
  return { props, ...render(<QuestionCard {...props} />) }
}

describe('QuestionCard — a pergunta no chat', () => {
  it('escolha única: marcar outra opção troca a escolhida; Responder manda a escolha', () => {
    const { props } = renderCard()
    expect((screen.getByText('Responder') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('A'))
    fireEvent.click(screen.getByText('B'))
    fireEvent.click(screen.getByText('Responder'))
    expect(props.onAnswer).toHaveBeenCalledWith([{ header: 'Abordagem', question: 'Qual caminho seguir?', selected: ['B'] }])
    // Enviado: não manda de novo enquanto o main não fecha o cartão.
    expect(screen.getByText('Enviando…')).toBeTruthy()
  })

  it('múltipla escolha: marca várias e desmarca', () => {
    const { props } = renderCard({ card: card({ questions: [multi] }) })
    expect(screen.getByText(/pode marcar mais de uma/)).toBeTruthy()
    fireEvent.click(screen.getByText('Login'))
    fireEvent.click(screen.getByText('Painel'))
    fireEvent.click(screen.getByText('Relatório'))
    fireEvent.click(screen.getByText('Login'))
    fireEvent.click(screen.getByText('Responder'))
    expect(props.onAnswer).toHaveBeenCalledWith([{ header: 'Telas', question: 'Quais telas entram?', selected: ['Painel', 'Relatório'] }])
  })

  it('"Outro…" com texto livre; Enter responde', () => {
    const { props } = renderCard()
    fireEvent.click(screen.getByText('Outro…'))
    expect((screen.getByText('Responder') as HTMLButtonElement).disabled).toBe(true)
    const input = screen.getByPlaceholderText('Sua resposta')
    fireEvent.change(input, { target: { value: 'Um terceiro caminho' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(props.onAnswer).toHaveBeenCalledWith([{ header: 'Abordagem', question: 'Qual caminho seguir?', selected: ['Um terceiro caminho'] }])
  })

  it('"Outro…" aceita várias linhas: Shift+Enter não envia, Enter envia com a quebra', () => {
    const { props } = renderCard()
    fireEvent.click(screen.getByText('Outro…'))
    const input = screen.getByPlaceholderText('Sua resposta')
    expect(input.tagName).toBe('TEXTAREA')
    fireEvent.change(input, { target: { value: 'linha 1' } })
    // fireEvent devolve false quando o padrão foi impedido: a quebra de linha é do navegador.
    expect(fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })).toBe(true)
    expect(props.onAnswer).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: 'linha 1\nlinha 2' } })
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false)
    expect(props.onAnswer).toHaveBeenCalledWith([{ header: 'Abordagem', question: 'Qual caminho seguir?', selected: ['linha 1\nlinha 2'] }])
  })

  it('ditado no "Outro…": o texto falado entra no campo da pergunta do microfone', () => {
    let deliver: (t: string) => void = () => {}
    const toggle = vi.fn()
    const useDictation: UseDictation = (onText) => {
      deliver = onText
      return { recording: false, busy: false, toggle }
    }
    renderCard({ useDictation })
    fireEvent.click(screen.getByText('Outro…'))
    fireEvent.click(screen.getByLabelText('Falar a resposta'))
    expect(toggle).toHaveBeenCalled()
    act(() => deliver('ditado aqui'))
    expect((screen.getByPlaceholderText('Sua resposta') as HTMLTextAreaElement).value).toBe('ditado aqui')
  })

  it('várias perguntas: Responder só quando todas têm resposta', () => {
    const { props } = renderCard({ card: card({ questions: [single, multi] }) })
    fireEvent.click(screen.getByText('A'))
    expect((screen.getByText('Responder') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('Painel'))
    fireEvent.click(screen.getByText('Responder'))
    expect(props.onAnswer).toHaveBeenCalledWith([
      { header: 'Abordagem', question: 'Qual caminho seguir?', selected: ['A'] },
      { header: 'Telas', question: 'Quais telas entram?', selected: ['Painel'] }
    ])
  })

  it('Cancelar chama onCancel; falhou, o cartão volta a aceitar clique', async () => {
    const onCancel = vi.fn(() => Promise.reject(new Error('sem ponte')))
    renderCard({ onCancel })
    fireEvent.click(screen.getByText('Cancelar'))
    expect(onCancel).toHaveBeenCalledTimes(1)
    await waitFor(() => expect((screen.getByText('Cancelar') as HTMLButtonElement).disabled).toBe(false))
  })

  it('prazo: a barra aparece e cada toque no cartão renova (onActivity)', () => {
    const { props, container } = renderCard()
    expect(container.querySelector('.countdown-track')).toBeTruthy()
    fireEvent.pointerDown(screen.getByText('Qual caminho seguir?'))
    fireEvent.pointerDown(screen.getByText('Opção B'))
    expect(props.onActivity).toHaveBeenCalledTimes(2)
  })

  it('pergunta livre: sem barra de prazo, avisa que o agente segue, tocar não renova nada', () => {
    const { props, container } = renderCard({ card: card({ livre: true, deadline: undefined }) })
    expect(container.querySelector('.countdown-track')).toBeNull()
    expect(container.querySelector('.qcard.livre')).toBeTruthy()
    expect(screen.getByText(/o agente segue trabalhando/)).toBeTruthy()
    fireEvent.pointerDown(screen.getByText('Opção B'))
    expect(props.onActivity).not.toHaveBeenCalled()
  })

  it('"Ouvir" lê a pergunta e as opções', () => {
    const onToggleSpeak = vi.fn()
    renderCard({ tts: { speakingId: null, onToggleSpeak } })
    fireEvent.click(screen.getByText('Ouvir'))
    expect(onToggleSpeak).toHaveBeenCalledWith('req1:q0', expect.stringContaining('Opção 1: A, Opção A.'))
  })

  it('subagente que pergunta aparece com a origem', () => {
    renderCard({ card: card({ agentId: 'x', agentLabel: 'executor › general-purpose' }) })
    expect(screen.getByText('O subagente executor › general-purpose pergunta')).toBeTruthy()
  })

  it('respondida fica no histórico com o que foi escolhido, sem botões', () => {
    renderCard({ live: false, card: card({ estado: 'respondida', answers: [{ header: 'Abordagem', question: 'Qual caminho seguir?', selected: ['B'] }] }) })
    expect(screen.getByText('Respondida')).toBeTruthy()
    expect(screen.getByText('Qual caminho seguir?')).toBeTruthy()
    expect(screen.getByText('B')).toBeTruthy()
    expect(screen.queryByText('Responder')).toBeNull()
  })

  it('aberta mas sem pedido vivo (app reiniciado) ou expirada: "Ficou sem resposta"', () => {
    renderCard({ live: false })
    expect(screen.getByText('Ficou sem resposta')).toBeTruthy()
    cleanup()
    renderCard({ live: false, card: card({ estado: 'dispensada' }) })
    expect(screen.getByText('Dispensada')).toBeTruthy()
  })
})
