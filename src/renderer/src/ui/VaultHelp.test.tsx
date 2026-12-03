import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { VaultHelpButton, VaultHelpPanel, useVaultHelp } from './VaultHelp'

function Harness({ onSwitch }: { onSwitch: () => void }): JSX.Element {
  const help = useVaultHelp()
  return (
    <>
      <label>
        Cofre <VaultHelpButton open={help.open} onToggle={help.toggle} panelId={help.panelId} />
        <input type="checkbox" aria-label="interruptor" onChange={onSwitch} />
      </label>
      {help.open && <VaultHelpPanel id={help.panelId} />}
    </>
  )
}

describe('VaultHelp', () => {
  it('o "?" abre e fecha a explicação sem ligar o cofre', () => {
    let switched = 0
    render(<Harness onSwitch={() => switched++} />)
    const button = screen.getByRole('button', { name: /ligar ou desligar o cofre/i })

    fireEvent.click(button)
    expect(screen.getByRole('region', { name: 'Como funciona o cofre' })).toBeTruthy()
    expect(screen.getByText(/Nenhuma senha sai do cofre/)).toBeTruthy()
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(switched).toBe(0)

    fireEvent.click(button)
    expect(screen.queryByRole('region', { name: 'Como funciona o cofre' })).toBeNull()
    expect(switched).toBe(0)
  })
})
