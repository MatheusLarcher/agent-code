import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createFundoMonitor } from './fundoMonitor'
import { createFundoStore, type FundoStore } from './fundoStore'
import { avaliarSdk, esperaFundoDeTeste, FundoAutomatico, idTarefaSdk, type EventoTarefa } from './tarefaSdk'
import type { TrabalhoFundo } from './tipos'

const MIN = 60_000
let dir: string
let store: FundoStore
let agora: number
let acordou: { convId: string; texto: string }[]
let notificou: string[]
let alertou: { taskId: string | undefined; mensagem: string }[]
let ocupada: boolean

const auto = (convId = 'c1'): FundoAutomatico => new FundoAutomatico({ store: () => store, convId, cwd: 'C:\\p', agora: () => agora })
const inicio = (extra: Partial<EventoTarefa> = {}): EventoTarefa => ({
  taskId: 't1', status: 'running', backgrounded: true, toolUseId: 'tu1', taskType: 'local_agent', description: 'Rodar a bateria de testes', ...extra
})
const tarefa = (): TrabalhoFundo | null => store.obter(idTarefaSdk('t1'))

function monitor(): ReturnType<typeof createFundoMonitor> {
  return createFundoMonitor({
    store,
    acordar: (convId, texto) => acordou.push({ convId, texto }),
    notificar: (_c, titulo, msg) => notificou.push(`${titulo}: ${msg}`),
    alertar: (t, mensagem) => alertou.push({ taskId: t.sdk?.taskId, mensagem }),
    ocupada: () => ocupada,
    agora: () => agora,
    log: () => {}
  })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fundo-sdk-'))
  store = createFundoStore(join(dir, 'fundo.json'), () => {})
  agora = Date.parse('2026-12-10T12:00:00.000Z')
  acordou = []
  notificou = []
  alertou = []
  ocupada = false
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('registro automático (FundoAutomatico)', () => {
  it('tarefa em segundo plano entra sozinha no registro, sem fundo_registrar', () => {
    auto().tarefa(inicio())
    const t = tarefa()
    expect(t).toMatchObject({ convId: 'c1', estado: 'ativo', titulo: 'Rodar a bateria de testes' })
    expect(t?.sdk).toMatchObject({ taskId: 't1', toolUseId: 'tu1', tipo: 'local_agent', fase: null })
  })

  it('tarefa em primeiro plano não entra; se for para o segundo plano depois, entra', () => {
    const a = auto()
    a.tarefa(inicio({ backgrounded: false }))
    expect(tarefa()).toBeNull()
    a.tarefa({ taskId: 't1', status: 'running', backgrounded: true })
    expect(tarefa()?.estado).toBe('ativo')
  })

  it('o fim da tarefa fecha o registro; a sessão que acaba cancela as que sobraram', () => {
    const a = auto()
    a.tarefa(inicio())
    a.tarefa({ taskId: 't1', status: 'completed' })
    expect(tarefa()?.estado).toBe('concluido')
    a.tarefa(inicio({ taskId: 't2', toolUseId: 'tu2' }))
    a.encerrar('a sessão terminou')
    expect(store.obter(idTarefaSdk('t2'))).toMatchObject({ estado: 'cancelado', ultimoMotivo: 'a sessão terminou' })
  })

  it('progresso (task_progress e passo do subagente) atualiza o relógio, no máximo 1x por minuto', () => {
    const a = auto()
    a.tarefa(inicio())
    const t0 = tarefa()?.sdk?.ultimoProgressoEm
    agora += 30_000
    a.passo('tu1')
    expect(tarefa()?.sdk?.ultimoProgressoEm).toBe(t0)
    agora += 40_000
    a.tarefa({ taskId: 't1', status: 'running', lastToolName: 'Bash', toolUses: 7 })
    expect(tarefa()?.sdk).toMatchObject({ ultimoProgressoEm: new Date(agora).toISOString(), ultimaFerramenta: 'Bash', passos: 7 })
    agora += 61_000
    a.passo('tu1')
    expect(tarefa()?.sdk?.ultimoProgressoEm).toBe(new Date(agora).toISOString())
  })

  it('o trabalho do neto e do bisneto conta como sinal de vida da tarefa vigiada (a árvore toda)', () => {
    const a = auto()
    a.tarefa(inicio())
    const t0 = tarefa()?.sdk?.ultimoProgressoEm
    agora += 61_000
    a.tarefa({ taskId: 'neto', status: 'running', backgrounded: false, toolUseId: 'tu-neto', parentToolUseId: 'tu1' })
    expect(tarefa()?.sdk?.ultimoProgressoEm).toBe(new Date(agora).toISOString())
    agora += 61_000
    a.tarefa({ taskId: 'bisneto', status: 'running', toolUseId: 'tu-bisneto', parentToolUseId: 'tu-neto' })
    expect(tarefa()?.sdk?.ultimoProgressoEm).toBe(new Date(agora).toISOString())
    expect(store.obter(idTarefaSdk('neto'))).toBeNull()
    expect(t0).not.toBe(tarefa()?.sdk?.ultimoProgressoEm)
  })

  it('não mexe em tarefa de outra conversa', () => {
    auto('c1').tarefa(inicio())
    auto('c2').tarefa({ taskId: 't1', status: 'completed' })
    expect(tarefa()?.estado).toBe('ativo')
  })
})

describe('vigia em duas fases (só avisa, nunca para)', () => {
  it('15 min sem progresso com a conversa ociosa → acorda o agente; +15 min → avisa o usuário; depois não repete', async () => {
    auto().tarefa(inicio())
    const m = monitor()
    agora += 14 * MIN
    await m.checarAgora()
    expect(acordou).toHaveLength(0)
    agora += 1 * MIN
    await m.checarAgora()
    expect(acordou).toHaveLength(1)
    expect(acordou[0].texto).toMatch(/sem sinal de progresso há 15 min/)
    expect(acordou[0].texto).toMatch(/TaskStop/)
    expect(tarefa()?.sdk?.fase).toBe('acordado')
    agora += 14 * MIN
    await m.checarAgora()
    expect(notificou).toHaveLength(0)
    agora += 1 * MIN
    await m.checarAgora()
    expect(notificou).toEqual([expect.stringMatching(/^Tarefa em segundo plano parada: "Rodar a bateria de testes" está sem progresso há 30 min/)])
    expect(alertou).toEqual([{ taskId: 't1', mensagem: expect.stringMatching(/você pode pará-la/) }])
    expect(tarefa()?.sdk?.fase).toBe('avisado')
    agora += 120 * MIN
    await m.checarAgora()
    expect(acordou).toHaveLength(1)
    expect(notificou).toHaveLength(1)
    expect(alertou).toHaveLength(1)
    // Continua ativa: o app não para nada sozinho.
    expect(tarefa()?.estado).toBe('ativo')
  })

  it('conversa ocupada adia o acordar; o aviso ao usuário não espera', async () => {
    auto().tarefa(inicio())
    const m = monitor()
    ocupada = true
    agora += 20 * MIN
    await m.checarAgora()
    expect(acordou).toHaveLength(0)
    ocupada = false
    await m.checarAgora()
    expect(acordou).toHaveLength(1)
    ocupada = true
    agora += 15 * MIN
    await m.checarAgora()
    expect(alertou).toHaveLength(1)
  })

  it('progresso depois do acordar rearma: uma parada nova é avisada de novo', async () => {
    const a = auto()
    a.tarefa(inicio())
    const m = monitor()
    agora += 15 * MIN
    await m.checarAgora()
    expect(acordou).toHaveLength(1)
    agora += 2 * MIN
    a.passo('tu1')
    expect(tarefa()?.sdk?.fase).toBeNull()
    agora += 15 * MIN
    await m.checarAgora()
    expect(acordou).toHaveLength(2)
    expect(alertou).toHaveLength(0)
  })

  it('ao abrir o app a tarefa do SDK é dada como encerrada (morreu com a sessão), sem acordar ninguém', async () => {
    auto().tarefa(inicio())
    agora += 60 * MIN
    await monitor().checarAgora(true)
    expect(tarefa()?.estado).toBe('cancelado')
    expect(acordou).toHaveLength(0)
  })

  it('avaliarSdk e o prazo de teste', () => {
    const s = { taskId: 't', toolUseId: null, tipo: null, ultimoProgressoEm: new Date(0).toISOString(), ultimaFerramenta: null, passos: null, fase: null, faseEm: null }
    expect(avaliarSdk(s, 15 * MIN - 1)).toBe('nada')
    expect(avaliarSdk(s, 15 * MIN)).toBe('acordar')
    expect(avaliarSdk({ ...s, fase: 'avisado', faseEm: new Date(MIN).toISOString() }, 999 * MIN)).toBe('nada')
    expect(esperaFundoDeTeste('20000')).toEqual({ esperaSdkMs: 20000, intervaloMs: 5000 })
    expect(esperaFundoDeTeste(undefined)).toEqual({})
    expect(esperaFundoDeTeste('abc')).toEqual({})
  })
})
