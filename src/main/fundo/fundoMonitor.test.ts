import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FatosFundo } from './avaliar'
import { createFundoMonitor, PREFIXO_FUNDO, textoAcordar, type FundoMonitorDeps } from './fundoMonitor'
import { createFundoStore, type FundoStore } from './fundoStore'

let dir: string
let store: FundoStore
let agora: number
let fatos: FatosFundo
let acordou: { convId: string; texto: string }[]
let avisos: string[]
let ocupada: boolean

const MIN = 60_000
const base = { convId: 'c1', cwd: 'C:\\p', titulo: 'Books', objetivo: '66 books', retomar: 'python gerar.py --pular' }

function monitor(extra: Partial<FundoMonitorDeps> = {}): ReturnType<typeof createFundoMonitor> {
  return createFundoMonitor({
    store,
    acordar: (convId, texto) => acordou.push({ convId, texto }),
    notificar: (_c, titulo, msg) => avisos.push(`${titulo}: ${msg}`),
    ocupada: () => ocupada,
    fatos: async () => fatos,
    agora: () => agora,
    log: () => {},
    ...extra
  })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fundo-mon-'))
  store = createFundoStore(join(dir, 'fundo.json'), () => {})
  agora = Date.parse('2026-12-01T12:00:00.000Z')
  fatos = { pidVivo: true, logExiste: true, logMtimeMs: agora - MIN, logFim: 'book 10/66\n' }
  acordou = []
  avisos = []
  ocupada = false
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('fundoMonitor', () => {
  it('nada roda antes de rendererPronto; depois a 1ª checagem é a de boot', async () => {
    const t = store.registrar({ ...base, pid: 5, log: 'C:\\p\\l.log' })
    fatos = { ...fatos, pidVivo: false }
    const m = monitor({ intervaloMs: 10 * MIN })
    m.iniciar()
    await Promise.resolve()
    expect(acordou).toHaveLength(0)
    m.rendererPronto()
    await vi.waitFor(() => expect(acordou).toHaveLength(1))
    m.parar()
    expect(acordou[0].convId).toBe('c1')
    expect(acordou[0].texto.startsWith(PREFIXO_FUNDO)).toBe(true)
    expect(acordou[0].texto).toContain(t.id)
    expect(acordou[0].texto).toContain('O Agent Code reiniciou')
    expect(store.obter(t.id)).toMatchObject({ retomadas: 1, ultimoMotivo: 'parou', pendente: null })
  })

  it('fora do boot só age na 2ª checagem seguida com a mesma situação', async () => {
    const t = store.registrar({ ...base, pid: 5, log: 'C:\\p\\l.log' })
    fatos = { ...fatos, pidVivo: false }
    const m = monitor()
    await m.checarAgora()
    expect(acordou).toHaveLength(0)
    expect(store.obter(t.id)?.pendente?.motivo).toBe('parou')
    await m.checarAgora()
    expect(acordou).toHaveLength(1)
    expect(acordou[0].texto).toContain('não existe mais')
    expect(acordou[0].texto).toContain('python gerar.py --pular')
  })

  it('rodando limpa pendente', async () => {
    const t = store.registrar({ ...base, pid: 5 })
    store.atualizar(t.id, { pendente: { motivo: 'parou', desde: 'x' } })
    await monitor().checarAgora()
    expect(store.obter(t.id)?.pendente).toBeNull()
    expect(acordou).toHaveLength(0)
  })

  it('conversa ocupada adia sem contar e mantém pendente', async () => {
    const t = store.registrar({ ...base, pid: 5 })
    fatos = { ...fatos, pidVivo: false }
    ocupada = true
    const m = monitor()
    await m.checarAgora(true)
    await m.checarAgora()
    expect(acordou).toHaveLength(0)
    expect(store.obter(t.id)).toMatchObject({ retomadas: 0, pendente: { motivo: 'parou' } })
    ocupada = false
    await m.checarAgora()
    expect(acordou).toHaveLength(1)
  })

  it('mesmo pid morto é avisado uma vez só; sem retomada, fecha calado; pid novo volta a avisar', async () => {
    const t = store.registrar({ ...base, pid: 5 })
    fatos = { ...fatos, pidVivo: false }
    const m = monitor()
    await m.checarAgora(true)
    expect(acordou).toHaveLength(1)
    for (let i = 0; i < 3; i++) {
      agora += 31 * MIN
      await m.checarAgora(i % 2 === 0)
      await m.checarAgora()
    }
    expect(acordou).toHaveLength(1)
    expect(store.obter(t.id)).toMatchObject({ estado: 'desistiu', retomadas: 1 })
    expect(avisos).toHaveLength(0)
    store.registrar({ ...base, id: t.id, pid: 6 })
    await m.checarAgora(true)
    expect(acordou).toHaveLength(2)
    expect(acordou[1].texto).toContain('o processo 6 não existe mais')
  })

  it('cooldown de 30 min pelo mesmo motivo e desiste depois de 5 retomadas', async () => {
    const t = store.registrar({ ...base, pid: 5 })
    fatos = { ...fatos, pidVivo: false }
    const m = monitor()
    await m.checarAgora(true)
    await m.checarAgora(true)
    expect(acordou).toHaveLength(1)
    for (let i = 0; i < 4; i++) {
      agora += 31 * MIN
      // A conversa relança e registra o pid novo, que morre de novo.
      store.registrar({ ...base, id: t.id, pid: 10 + i })
      await m.checarAgora(true)
    }
    expect(store.obter(t.id)?.retomadas).toBe(5)
    agora += 31 * MIN
    store.registrar({ ...base, id: t.id, pid: 20 })
    await m.checarAgora(true)
    expect(acordou).toHaveLength(5)
    expect(store.obter(t.id)?.estado).toBe('desistiu')
    expect(avisos[0]).toMatch(/Parei de tentar retomar "Books"/)
  })

  it('travado: pid vivo e log parado', async () => {
    store.registrar({ ...base, pid: 5, log: 'C:\\p\\l.log' })
    fatos = { ...fatos, logMtimeMs: agora - 40 * MIN }
    await monitor().checarAgora(true)
    expect(acordou[0].texto).toMatch(/parece travado/)
  })

  it('terminou: acorda até 2x e depois fecha como concluído avisando o usuário', async () => {
    const t = store.registrar({ ...base, pid: 5, log: 'C:\\p\\l.log', marcaFim: 'TUDO PRONTO' })
    fatos = { ...fatos, logFim: Array.from({ length: 30 }, (_, i) => `linha ${i}`).join('\n') + '\nTUDO PRONTO\n' }
    const m = monitor()
    await m.checarAgora(true)
    expect(acordou[0].texto).toMatch(/terminou segundo o log/)
    expect(acordou[0].texto).toContain('fundo_concluir')
    expect(acordou[0].texto).not.toContain('linha 10')
    expect(acordou[0].texto).toContain('linha 29')
    agora += 31 * MIN
    await m.checarAgora(true)
    agora += 31 * MIN
    await m.checarAgora(true)
    expect(acordou).toHaveLength(2)
    expect(store.obter(t.id)?.estado).toBe('concluido')
    expect(avisos).toHaveLength(1)
    expect(store.obter(t.id)?.retomadas).toBe(0)
  })

  it('incerto: só no boot e no máximo 3 vezes', async () => {
    const t = store.registrar({ ...base })
    fatos = { pidVivo: null, logExiste: false, logMtimeMs: null, logFim: '' }
    const m = monitor()
    await m.checarAgora()
    await m.checarAgora()
    expect(acordou).toHaveLength(0)
    for (let i = 0; i < 5; i++) {
      agora += 31 * MIN
      await m.checarAgora(true)
    }
    expect(acordou).toHaveLength(3)
    expect(acordou[0].texto).toMatch(/O Agent Code reiniciou; confira se "Books" \(id .+\) ainda está rodando/)
    expect(store.obter(t.id)?.retomadas).toBe(3)
  })

  it('erro num trabalho não derruba os outros; ignora encerrados; sem reentrância', async () => {
    const a = store.registrar({ ...base, pid: 5 })
    store.registrar({ ...base, convId: 'c2', pid: 6 })
    const fechado = store.registrar({ ...base, convId: 'c3', pid: 7 })
    store.atualizar(fechado.id, { estado: 'concluido' })
    let chamadas = 0
    const m = monitor({
      fatos: async (t) => {
        chamadas++
        if (t.id === a.id) throw new Error('falhou')
        return { ...fatos, pidVivo: false }
      }
    })
    await Promise.all([m.checarAgora(true), m.checarAgora(true)])
    expect(chamadas).toBe(2)
    expect(acordou.map((x) => x.convId)).toEqual(['c2'])
  })

  it('textoAcordar de parou cita objetivo, retomar e as últimas linhas', () => {
    const t = store.registrar({ ...base, pid: 5, log: 'C:\\p\\l.log' })
    const txt = textoAcordar(t, { tipo: 'parou', motivo: 'o processo 5 não existe mais' }, { ...fatos, logFim: 'book 41/66\n' }, false)
    expect(txt.startsWith(PREFIXO_FUNDO)).toBe(true)
    expect(txt).toContain('book 41/66')
    expect(txt).toContain('66 books')
    expect(txt).toContain('Não refaça o que já foi feito')
    expect(txt).not.toContain('reiniciou')
  })
})
