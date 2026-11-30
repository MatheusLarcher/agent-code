import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { CloudInspectionDto } from '@shared/databaseBackup'
import { CloudSwitchDialog } from './CloudSwitchDialog'

const lado = (side: 'local' | 'nuvem', conversations: number) => ({ side, reachable: true, exists: true, conversations, lastUpdate: null, serverVersion: '18', error: undefined })

const ligar: CloudInspectionDto = {
  action: 'ligar',
  local: lado('local', 37),
  cloud: lado('nuvem', 2),
  otherInstallations: [],
  suggested: null,
  olderCloudServer: false,
  options: [
    { keep: 'local', copies: true, overwrites: 'nuvem', description: 'As conversas deste PC sobem para a nuvem.' },
    { keep: 'nuvem', copies: false, overwrites: null, description: 'O app passa a usar a nuvem como ela está.' }
  ]
} as unknown as CloudInspectionDto

describe('troca local ↔ nuvem', () => {
  it('diz que a troca não junta e que só vale no Confirmar; manter a nuvem avisa quantas conversas saem da tela (30/11)', () => {
    const onConfirm = vi.fn()
    render(<CloudSwitchDialog inspection={ligar} busy={false} onConfirm={onConfirm} onCancel={vi.fn()} />)
    expect(screen.getByText(/os dois lados não se juntam/)).toBeTruthy()
    expect(screen.queryByText(/tira da tela/)).toBeNull()
    fireEvent.click(screen.getByLabelText(/Manter os dados da nuvem/))
    expect(screen.getByText(/este PC tem 37 conversa\(s\) e a nuvem tem 2\. Manter a nuvem tira da tela as 37/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(onConfirm).toHaveBeenCalledWith('nuvem')
  })
})
