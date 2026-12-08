import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { DEFAULT_CONFIG } from '@shared/ipc'

vi.mock('../ui/UiProvider', () => ({ useUI: () => ({ notify: vi.fn() }) }))

import { PainelAssistentes } from './PainelAssistentes'

afterEach(cleanup)

describe('PainelAssistentes (painel da direita)', () => {
  it('abre fora das Configurações sem quebrar a tela', async () => {
    ;(window as unknown as { api: Record<string, unknown> }).api = {
      ...((window as unknown as { api?: Record<string, unknown> }).api ?? {}),
      getConfig: vi.fn().mockResolvedValue(DEFAULT_CONFIG),
      setConfig: vi.fn().mockResolvedValue(undefined)
    }
    render(<PainelAssistentes />)
    expect(await screen.findByText(/Memorista/)).toBeTruthy()
    expect(screen.queryByText(/Vigia/)).toBeNull()
  })
})
