import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { SkillRepetidasGrupo } from '@shared/ipc'
import { SkillRepetidas } from './SkillRepetidas'

const GRUPO: SkillRepetidasGrupo = {
  tipo: 'Revisão de código',
  motivo: 'As duas revisam o código antes de enviar.',
  skills: [
    { name: 'code-review', description: 'revisa', usos: 2 },
    { name: 'adversarial-review', description: 'revisa duro', usos: 9 }
  ],
  recomendada: 'adversarial-review'
}
const TEXTO = '---\nname: adversarial-review\ndescription: junta\n---\ncorpo\n'

function stub(): Record<string, ReturnType<typeof vi.fn>> {
  const api = {
    skillRepetidasProcurar: vi.fn(async () => ({ ok: true, grupos: [GRUPO], analisadas: 80 })),
    skillJuncaoPrevia: vi.fn(async () => ({ ok: true, texto: TEXTO })),
    skillJuncaoAplicar: vi.fn(async () => ({ ok: true, backup: 'C:/dados/skills-removidas-2026-12-02' }))
  }
  ;(window as unknown as { api: unknown }).api = api
  return api
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Skills repetidas', () => {
  it('procura, mostra os usos, marca a mais usada e junta com prévia antes de gravar', async () => {
    const api = stub()
    const onMudou = vi.fn()
    render(<SkillRepetidas onMudou={onMudou} />)
    fireEvent.click(screen.getByRole('button', { name: 'Procurar repetidas' }))
    await screen.findByText('Revisão de código')
    expect(screen.getByText('usada 9 vezes')).toBeTruthy()
    expect(screen.getByText('mais usada')).toBeTruthy()
    expect((screen.getByRole('radio', { name: /adversarial-review/ }) as HTMLInputElement).checked).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Juntar com IA' }))
    const previa = (await screen.findByRole('textbox')) as HTMLTextAreaElement
    expect(previa.value).toBe(TEXTO)
    expect(api.skillJuncaoPrevia).toHaveBeenCalledWith(['code-review', 'adversarial-review'], 'adversarial-review')
    expect(api.skillJuncaoAplicar).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Gravar skill juntada' }))
    await waitFor(() => expect(onMudou).toHaveBeenCalled())
    expect(api.skillJuncaoAplicar).toHaveBeenCalledWith(['code-review', 'adversarial-review'], 'adversarial-review', TEXTO)
    expect(screen.getByRole('status').textContent).toContain('adversarial-review agora reúne code-review')
    expect(screen.queryByText('Revisão de código')).toBeNull()
  })

  it('sem repetidas, diz quantas olhou; com erro, mostra o motivo', async () => {
    const api = stub()
    api.skillRepetidasProcurar.mockResolvedValueOnce({ ok: true, grupos: [], analisadas: 80 })
    render(<SkillRepetidas onMudou={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: 'Procurar repetidas' }))
    await screen.findByText('Nenhuma repetida entre as 80 skills que você instalou.')
    api.skillRepetidasProcurar.mockResolvedValueOnce({ ok: false, message: 'O Claude não respondeu a tempo. Tente de novo em instantes.' })
    fireEvent.click(screen.getByRole('button', { name: 'Procurar repetidas' }))
    expect((await screen.findByRole('alert')).textContent).toContain('não respondeu a tempo')
  })
})
