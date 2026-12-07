import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { ArquivosPainel, arvoreDe } from './ArquivosPainel'

const nodes = [
  { path: 'src', name: 'src', isDir: true },
  { path: 'src/App.tsx', name: 'App.tsx', isDir: false },
  { path: 'README.md', name: 'README.md', isDir: false }
]

describe('ArquivosPainel', () => {
  it('árvore: pastas primeiro, depois arquivos, com o nível de cada um', () => {
    expect(arvoreDe(nodes).map((n) => [n.path, n.nivel])).toEqual([['src', 0], ['src/App.tsx', 1], ['README.md', 0]])
  })
  it('lista os arquivos; pasta recolhe; clicar no arquivo abre', () => {
    const onAbrir = vi.fn()
    render(<ArquivosPainel nodes={nodes} projeto="C:/p" onAbrir={onAbrir} />)
    expect(screen.getByText('App.tsx')).toBeTruthy()
    act(() => fireEvent.click(screen.getByRole('treeitem', { name: /src/ })))
    expect(screen.queryByText('App.tsx')).toBeNull()
    act(() => fireEvent.click(screen.getByRole('treeitem', { name: /README.md/ })))
    expect(onAbrir).toHaveBeenCalledWith('C:/p/README.md')
  })
  it('sem projeto aberto: diz o que fazer', () => {
    render(<ArquivosPainel nodes={[]} projeto="" onAbrir={vi.fn()} />)
    expect(screen.getByText('Abra uma conversa num projeto para ver os arquivos dele.')).toBeTruthy()
  })
})
