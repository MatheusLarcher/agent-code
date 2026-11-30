// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { ImportadorPrincipal, type LinhaOrigem } from './importarDoPrincipal'

/** Importador com a leitura da origem trocada por linhas prontas (sem Postgres). */
function montar(linhas: LinhaOrigem[], jaAqui: string[] = [], disponivel = true) {
  const gravadas: string[] = []
  const repo = {
    loadConversations: vi.fn(async ({ ids }: { ids?: string[] }) => (ids ?? []).filter((id) => jaAqui.includes(id) || gravadas.includes(id)).map((id) => ({ id })))
  }
  const gravar = vi.fn(async (id: string, texto: string) => {
    if (id === 'quebrada') throw new Error('documento inválido')
    expect(typeof texto).toBe('string') // o main só repassa o texto (P47)
    gravadas.push(id)
    return { revision: 1 }
  })
  const imp = new ImportadorPrincipal({
    origemPgdata: () => 'x',
    binDir: () => 'x',
    tmpDir: () => 'x',
    repositorio: () => repo as never,
    gravar,
    pausaMs: 0,
    disponivel: () => disponivel
  })
  ;(imp as unknown as { lerOrigem: () => Promise<unknown> }).lerOrigem = async () => ({ linhas, memorias: new Map() })
  return { imp, repo, gravar }
}

const conv = (id: string, titulo: string, pedidos: number): LinhaOrigem => ({
  id, titulo, pasta: 'C:\\proj', pedidos, texto: JSON.stringify({ id, title: titulo }), updated_at: '2026-11-26T21:00:00Z'
})

describe('importar do Agent Code original', () => {
  it('lista as conversas e marca as que já estão aqui', async () => {
    const { imp } = montar([conv('a', 'Relatório', 3), conv('b', 'Loja', 1)], ['b'])
    expect(await imp.listar()).toEqual({
      ok: true,
      conversas: [
        { id: 'a', titulo: 'Relatório', pasta: 'C:\\proj', atualizadaEm: '2026-11-26T21:00:00.000Z', pedidos: 3, jaExiste: false },
        { id: 'b', titulo: 'Loja', pasta: 'C:\\proj', atualizadaEm: '2026-11-26T21:00:00.000Z', pedidos: 1, jaExiste: true }
      ]
    })
  })

  it('importa as escolhidas pelo texto, pula as que já existem e nunca sobrescreve', async () => {
    const { imp, gravar } = montar([conv('a', 'A', 1), conv('b', 'B', 1), conv('c', 'C', 1)], ['b'])
    await imp.listar()
    expect(await imp.importar(['a', 'b'])).toEqual({ ok: true, importadas: 1, puladas: 1, falhas: [] })
    expect(gravar).toHaveBeenCalledTimes(1)
    expect(gravar.mock.calls[0][0]).toBe('a')
    expect(await imp.importar(['a'])).toEqual({ ok: true, importadas: 0, puladas: 1, falhas: [] })
  })

  it('uma conversa que falha não derruba as outras', async () => {
    const { imp } = montar([conv('quebrada', 'Q', 1), conv('ok', 'OK', 1)])
    await imp.listar()
    expect(await imp.importar(['quebrada', 'ok'])).toMatchObject({ ok: true, importadas: 1, falhas: [expect.stringContaining('Q: documento inválido')] })
  })

  it('sem listar antes, ou fora da Homol, não importa', async () => {
    const { imp } = montar([conv('a', 'A', 1)])
    expect((await imp.importar(['a'])).ok).toBe(false)
    expect(await montar([conv('a', 'A', 1)], [], false).imp.listar()).toMatchObject({ ok: false })
  })
})
