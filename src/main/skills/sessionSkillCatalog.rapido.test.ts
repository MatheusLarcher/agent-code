// @vitest-environment node
// P64: com o disco igual e o catálogo já anunciado, o envio não espera a sincronização do kit; uma
// versão nova achada em segundo plano é recarregada no envio seguinte.
import { describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const base = mkdtempSync(join(tmpdir(), 'skills-rapido-'))
const sync = vi.hoisted(() => ({ fn: vi.fn() }))
vi.mock('../store', () => ({ getCacheInfo: () => ({ dir: base, skillsDir: join(base, 'cache-skills') }) }))
vi.mock('../config', async () => {
  const { DEFAULT_CONFIG } = await vi.importActual<typeof import('../../shared/ipc')>('../../shared/ipc')
  return { loadConfig: () => DEFAULT_CONFIG }
})
vi.mock('./skillSync', () => ({ skillSync: () => ({ syncManaged: sync.fn }) }))

describe('catálogo de skills: caminho rápido (P64)', () => {
  it('2º envio não espera a sincronização; versão nova do kit recarrega no envio seguinte', async () => {
    const cwd = join(base, 'projeto')
    const home = join(base, 'home')
    mkdirSync(join(cwd, '.claude', 'skills', 'minha-skill'), { recursive: true })
    mkdirSync(home, { recursive: true })
    writeFileSync(join(cwd, '.claude', 'skills', 'minha-skill', 'SKILL.md'), '---\nname: minha-skill\ndescription: faz algo\n---\ncorpo')
    const reloadSkills = vi.fn(async () => ({ skills: [{ name: 'minha-skill' }] }))
    const { SessionSkillCatalog } = await import('./sessionSkillCatalog')
    const cat = new SessionSkillCatalog(cwd, { appRoot: base, userHome: home }, () => ({ reloadSkills }) as never)

    sync.fn.mockResolvedValueOnce({ version: 'v1', ran: true, result: { errors: [] } })
    expect(await cat.refresh()).toContain('SKILL_CATALOG_UPDATE') // 1º envio: caminho completo
    expect(reloadSkills).toHaveBeenCalledTimes(1)

    let terminar: (v: unknown) => void = () => {}
    sync.fn.mockReturnValueOnce(new Promise((r) => (terminar = r)))
    // 2º envio: a sincronização fica pendente e mesmo assim o refresh volta na hora.
    expect(await cat.refresh()).toBe('')
    expect(sync.fn).toHaveBeenCalledTimes(2)

    // Ela termina achando versão nova do kit → o próximo envio recarrega.
    terminar({ version: 'v2', ran: true, result: { errors: [] } })
    await new Promise((r) => setTimeout(r, 0))
    sync.fn.mockResolvedValueOnce({ version: 'v2', ran: false, result: { errors: [] } })
    await cat.refresh()
    expect(reloadSkills).toHaveBeenCalledTimes(2)
  })
})
