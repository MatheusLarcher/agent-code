import { describe, expect, it, vi } from 'vitest'
import { McpTaskRegistry } from './mcpTasks'
import { createMcpTools, MCP_MAX_PROJETOS } from './mcpTools'

type Proj = { cwd: string; total: number; updatedAt: string }

function tools(projects?: () => Promise<Proj[]>) {
  return createMcpTools({
    registry: new McpTaskRegistry(),
    conversationExists: async () => false,
    deliver: vi.fn(),
    interrupt: vi.fn(),
    dropQueued: vi.fn(),
    answer: vi.fn(),
    newConversationId: () => 'c-novo',
    ...(projects ? { projects } : {})
  })
}

describe('agent_code_projetos', () => {
  it('lista do mais recente ao mais antigo, com nome da pasta, sem pasta vazia', async () => {
    const t = tools(async () => [
      { cwd: 'C:/proj/antigo', total: 2, updatedAt: '2026-11-01T10:00:00.000Z' },
      { cwd: '', total: 9, updatedAt: '2026-12-03T10:00:00.000Z' },
      { cwd: 'C:/proj/2D-Hub/', total: 5, updatedAt: '2026-12-02T10:00:00.000Z' }
    ])
    const out = await t.call('agent_code_projetos', {})
    expect(out?.isError).toBeUndefined()
    expect(out?.value).toEqual({
      projetos: [
        { nome: '2D-Hub', pasta: 'C:/proj/2D-Hub/', conversas: 5, ultima_atividade: '2026-12-02T10:00:00.000Z', repositorio: null },
        { nome: 'antigo', pasta: 'C:/proj/antigo', conversas: 2, ultima_atividade: '2026-11-01T10:00:00.000Z', repositorio: null }
      ]
    })
  })

  it(`corta em ${MCP_MAX_PROJETOS}; sem a fonte, lista vazia; falha da fonte vira erro legível`, async () => {
    const muitos = Array.from({ length: MCP_MAX_PROJETOS + 10 }, (_, i) => ({
      cwd: `C:/p/${i}`, total: 1, updatedAt: new Date(2026, 0, 1 + i).toISOString()
    }))
    const cheio = await tools(async () => muitos).call('agent_code_projetos', {})
    expect((cheio?.value as { projetos: unknown[] }).projetos).toHaveLength(MCP_MAX_PROJETOS)
    expect((await tools().call('agent_code_projetos', {}))?.value).toEqual({ projetos: [] })
    const falha = await tools(async () => { throw new Error('banco fora') }).call('agent_code_projetos', {})
    expect(falha?.isError).toBe(true)
    expect(falha?.value).toEqual({ erro: 'Não consegui ler os projetos: banco fora' })
  })
})

describe('agent_code_projetos: repositório', () => {
  it('traz o repositório de cada pasta; falha ao ler vira null', async () => {
    const t = createMcpTools({
      registry: new McpTaskRegistry(),
      conversationExists: async () => false,
      deliver: vi.fn(),
      interrupt: vi.fn(),
      dropQueued: vi.fn(),
      answer: vi.fn(),
      newConversationId: () => 'c-novo',
      projects: async () => [
        { cwd: 'C:/Hub/video', total: 1, updatedAt: '2026-12-03T10:00:00.000Z' },
        { cwd: 'C:/solta', total: 1, updatedAt: '2026-12-02T10:00:00.000Z' },
        { cwd: 'C:/quebra', total: 1, updatedAt: '2026-12-01T10:00:00.000Z' }
      ],
      repoOf: async (cwd) => {
        if (cwd === 'C:/quebra') throw new Error('sem acesso')
        return cwd.startsWith('C:/Hub') ? 'Hub' : null
      }
    })
    const out = (await t.call('agent_code_projetos', {}))?.value as { projetos: Array<{ repositorio: string | null }> }
    expect(out.projetos.map((p) => p.repositorio)).toEqual(['Hub', null, null])
  })
})
