import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AUTO_EFFORT } from '@shared/ipc'
import { ModelEffortPicker, type ModelPickerProps } from './ModelEffortPicker'
import { AUTO_EFFORT_HINT } from './EffortPicker'
import { effortLevelsFor } from '../effortOptions'

afterEach(cleanup)

const LEVELS = effortLevelsFor('claude-sonnet-5-5')
const MODELS = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5' }
]

function renderPicker(over: Partial<ModelPickerProps> = {}) {
  const props: ModelPickerProps = {
    models: MODELS,
    model: 'claude-sonnet-5-5',
    modelLocked: false,
    onModelChange: vi.fn(),
    onModelLockedClick: vi.fn(),
    effortLevels: LEVELS,
    effort: 'high',
    effortAutoAvailable: true,
    effortLocked: false,
    onEffortChange: vi.fn(),
    ...over
  }
  return { ...render(<ModelEffortPicker {...props} />), props }
}

const trigger = (): HTMLElement => screen.getByRole('button', { name: /^Modelo:/ })
const open = (): HTMLElement => {
  fireEvent.click(trigger())
  return screen.getByRole('dialog', { name: 'Modelo e esforço' })
}

describe('ModelEffortPicker', () => {
  it('um botão só mostra o modelo e o esforço; o painel começa fechado', () => {
    renderPicker()
    expect(trigger().textContent).toBe('Sonnet 5.5Alto')
    expect(trigger().getAttribute('aria-label')).toBe('Modelo: Sonnet 5.5 · Esforço: Alto')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('o painel tem os modelos em cima e o esforço embaixo', () => {
    renderPicker()
    const pop = open()
    const list = screen.getByRole('listbox', { name: 'Modelo' })
    const steps = screen.getByRole('radiogroup', { name: 'Esforço' })
    expect(pop.contains(list) && pop.contains(steps)).toBe(true)
    // listbox antes do radiogroup na ordem do documento
    expect(list.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5'])
    expect(screen.getByRole('option', { name: 'Sonnet 5.5' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('radio', { name: 'Alto' }).getAttribute('aria-checked')).toBe('true')
  })

  it('escolher o modelo chama onModelChange e o painel fica aberto para o esforço', () => {
    const { props } = renderPicker()
    open()
    fireEvent.click(screen.getByRole('option', { name: 'Opus 5.5' }))
    expect(props.onModelChange).toHaveBeenCalledWith('claude-opus-5-5')
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('teclado na lista: setas andam e Enter escolhe', () => {
    const { props } = renderPicker()
    open()
    const list = screen.getByRole('listbox')
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    fireEvent.keyDown(list, { key: 'Enter' })
    expect(props.onModelChange).toHaveBeenCalledWith('claude-haiku-5-5')
  })

  it('clicar num degrau ou usar as setas grava o esforço', () => {
    const { props } = renderPicker()
    open()
    fireEvent.click(screen.getByRole('radio', { name: 'Médio' }))
    expect(props.onEffortChange).toHaveBeenLastCalledWith('medium')
    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'ArrowRight' })
    expect(props.onEffortChange).toHaveBeenLastCalledWith('xhigh')
  })

  it('na posição Automático aparece a mensagem exata e o nível em uso', () => {
    renderPicker({ effort: AUTO_EFFORT, runningEffort: 'high' })
    expect(trigger().textContent).toBe('Sonnet 5.5Auto · Alto')
    open()
    expect(screen.getByRole('note').textContent).toBe(AUTO_EFFORT_HINT)
    expect(screen.getByText(/em uso: Alto/)).toBeTruthy()
  })

  it('sem TypeSafe a posição Automático não existe', () => {
    renderPicker({ effortAutoAvailable: false, effort: 'low' })
    open()
    expect(screen.queryByRole('radio', { name: 'Automático' })).toBeNull()
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('valor fora da lista cai no nível recortado ao teto do modelo', () => {
    const upToHigh = LEVELS.filter((l) => ['low', 'medium', 'high'].includes(l.value))
    renderPicker({ effortLevels: upToHigh, effort: 'max', effortAutoAvailable: false })
    expect(trigger().textContent).toBe('Sonnet 5.5Alto')
  })

  it('modelo sem esforço (Ollama): sem escada', () => {
    renderPicker({ effortLevels: [] })
    expect(trigger().getAttribute('aria-label')).toBe('Modelo: Sonnet 5.5')
    open()
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })

  it('travado: não abre e chama onModelLockedClick', () => {
    const { props } = renderPicker({ modelLocked: true })
    fireEvent.click(trigger())
    expect(props.onModelLockedClick).toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Escape fecha e devolve o foco ao botão; clique fora também fecha', () => {
    renderPicker()
    open()
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger())
    open()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('com tarefa em andamento avisa que muda a partir da próxima mensagem', () => {
    renderPicker({ busy: true })
    expect(trigger().getAttribute('data-tip')).toMatch(/Muda a partir da próxima mensagem/)
  })
})
