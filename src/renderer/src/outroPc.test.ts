import { describe, expect, it } from 'vitest'
import type { Conversation } from './types'
import { pastaDe, projetosDeOutroPc } from './outroPc'

const conv = (id: string, updatedAt: number, remotePath?: string): Conversation =>
  ({ id, title: id, cwd: '', remotePath, updatedAt }) as unknown as Conversation

describe('projetos do outro PC na barra lateral', () => {
  it('nome da pasta com barra de Windows ou de Mac', () => {
    expect(pastaDe('C:\\projects\\Aplicativo Web')).toBe('Aplicativo Web')
    expect(pastaDe('/Users/x/agent-code/')).toBe('agent-code')
  })

  it('um projeto por pasta de lá; sandbox de lá junto; mais recente primeiro', () => {
    const remotos = new Map([
      ['C:\\projects\\projeto-a-main', [conv('m1', 10, 'C:\\projects\\projeto-a-main'), conv('m2', 30, 'C:\\projects\\projeto-a-main')]],
      ['C:\\projects\\Aplicativo Web', [conv('c1', 50, 'C:\\projects\\Aplicativo Web')]],
      ['C:\\Users\\k\\agent-code-local\\sandbox\\2026-11-26_a', [conv('s1', 5)]],
      ['C:\\Users\\k\\agent-code-local\\sandbox\\2026-11-27_b', [conv('s2', 6)]]
    ])
    const ps = projetosDeOutroPc(remotos)
    expect(ps.map((p) => [p.name, p.total])).toEqual([['Aplicativo Web', 1], ['projeto-a-main', 2], ['Sandbox', 2]])
    expect(ps[1].conversations.map((c) => c.id)).toEqual(['m2', 'm1'])
    expect(ps.every((p) => p.remoto && p.path.startsWith('outro-pc:'))).toBe(true)
  })
})
