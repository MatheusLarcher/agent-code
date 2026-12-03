import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { memorySavedLabel, savedMemories } from './memorySaved'
import { MemorySavedNote } from './MemorySavedNote'

const ok = { isError: false, text: 'ok' }
const propose = (input: Record<string, unknown>, result: unknown = ok) => ({ kind: 'tool-use', name: 'mcp__memory__memory_propose', input, result })

describe('savedMemories', () => {
  it('só memory_propose com sucesso; a última operação da mesma memória vence', () => {
    const list = savedMemories([
      propose({ op: 'create', rel_path: 'a.md', title: 'A' }),
      propose({ op: 'create', rel_path: 'b.md', title: 'B' }, { isError: true, text: 'falhou' }),
      propose({ op: 'create', rel_path: 'c.md' }, null),
      { kind: 'tool-use', name: 'mcp__memory__memory_list', input: {}, result: ok },
      propose({ op: 'update', rel_path: 'a.md', title: 'A2' }),
      propose({ op: 'retire', rel_path: 'pasta\\velha.md' })
    ])
    expect(list).toEqual([
      { op: 'update', relPath: 'a.md', title: 'A2' },
      { op: 'retire', relPath: 'pasta/velha.md', title: '' }
    ])
  })

  it('histórico antigo: falha e conflito sem isError não viram "Memória salva"', () => {
    const list = savedMemories([
      propose({ op: 'create', rel_path: '2D/2dev.md', title: 'X' }, { isError: false, text: 'memory_propose falhou: rel_path deve ser um slug kebab-case' }),
      propose({ op: 'create', rel_path: 'b.md', title: 'B' }, { isError: false, text: 'Conflito em b.md: colide.' }),
      propose({ op: 'create', rel_path: '2d/dois-dev.md', title: 'Y' }, { isError: false, text: 'Memória aplicada: 2d/dois-dev.md.' })
    ])
    expect(list).toEqual([{ op: 'create', relPath: '2d/dois-dev.md', title: 'Y' }])
  })

  it('op desconhecida vira create; entrada leve (sem input) não quebra', () => {
    expect(savedMemories([propose({ op: 'x', rel_path: 'z.md' }), { name: 'mcp__memory__memory_propose', result: ok }]))
      .toEqual([{ op: 'create', relPath: 'z.md', title: '' }, { op: 'create', relPath: '', title: '' }])
  })

  it('rótulo: título; sem ele, o nome do arquivo legível', () => {
    expect(memorySavedLabel({ op: 'create', relPath: 'x/regra-de-ouro.md', title: '' })).toBe('regra de ouro')
    expect(memorySavedLabel({ op: 'create', relPath: '', title: '' })).toBe('nova memória')
  })
})

describe('MemorySavedNote', () => {
  it('mostra o verbo e o título; nada quando vazio', () => {
    const { container, rerender } = render(<MemorySavedNote items={[{ op: 'create', relPath: 'a.md', title: 'Regra A' }, { op: 'retire', relPath: 'b.md', title: 'Velha' }]} animate />)
    expect(screen.getByText(/Memória salva/)).toBeTruthy()
    expect(screen.getByText('Regra A')).toBeTruthy()
    expect(screen.getByText(/Memória aposentada/)).toBeTruthy()
    expect(container.querySelector('.mem-saved.fresh')).toBeTruthy()
    rerender(<MemorySavedNote items={[]} />)
    expect(container.querySelector('.mem-saved')).toBeNull()
  })

  it('botão da pasta só com onReveal; manda o relPath da memória', () => {
    const items = [{ op: 'create' as const, relPath: '2D/regra.md', title: 'Regra' }]
    const { rerender } = render(<MemorySavedNote items={items} />)
    expect(screen.queryByRole('button', { name: /na pasta/ })).toBeNull()
    const revealed: string[] = []
    rerender(<MemorySavedNote items={items} onReveal={(p) => revealed.push(p)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar 2D/regra.md na pasta' }))
    expect(revealed).toEqual(['2D/regra.md'])
  })
})
