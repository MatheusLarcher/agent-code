// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HandoffProjectPlan, HandoffProjectSnapshot } from '../../shared/handoffProject'
import { PROJECT_AUTO_START_MS } from '../../shared/handoffProject'
import type { HandoffQueueDecision } from '../../shared/handoffTracking'
import { closeHarnesses, harness, type Harness } from './handoffTrackerHarness'
import { ProjectAutoStart } from './projectAutoStart'
import { ProjectQueueService } from './projectQueueService'
import { ProjectQueueStore } from './projectQueueStore'

/**
 * A pasta suja segura o plano por um tempo e avisa; sem ação do usuário, ele
 * começa sozinho com a lista do que já estava lá. "Não iniciar" para a contagem.
 */

const services: ProjectQueueService[] = []
afterEach(async () => {
  for (const service of services.splice(0)) service.stop()
  await closeHarnesses()
})

interface Setup {
  h: Harness
  service: ProjectQueueService
  git: { dirty: string[]; wait: Promise<void> | null }
  announced: string[]
  plan(lote: string, conv: string, titulo: string): Promise<void>
  gate(conv: string): Promise<HandoffQueueDecision>
  view(lote: string): HandoffProjectPlan | undefined
}

async function setup(autoStartMs: number): Promise<Setup> {
  let service!: ProjectQueueService
  const h = await harness({ attach: false, deps: { onChanged: (conv) => service?.changed(conv) } })
  const git: Setup['git'] = { dirty: ['src/x.ts', 'src/y.ts'], wait: null }
  const announced: string[] = []
  let snapshot: HandoffProjectSnapshot | null = null
  service = new ProjectQueueService({
    repository: () => h.repo,
    store: new ProjectQueueStore(null),
    git: {
      dirty: async () => {
        await git.wait
        return [...git.dirty]
      },
      head: async () => 'c0',
      snapshot: async () => new Map()
    },
    evaluate: async () => ({ cancelled: false, decisao: 'ESPERAR', motivo: 'm', falhou: false, alterados: [], registro: null }),
    notify: () => undefined,
    publish: (next) => {
      snapshot = next
    },
    announce: (conv, texto) => announced.push(`${conv}: ${texto}`),
    autoStartMs,
    turnRunning: (conv) => h.tracker.isTurnRunning(conv),
    lastActivityMs: (conv) => h.tracker.lastActivityMs(conv),
    bootedAt: () => h.tracker.startedAt,
    now: () => h.now(),
    caseInsensitive: true,
    debounceMs: 1
  })
  services.push(service)
  return {
    h,
    service,
    git,
    announced,
    async plan(lote, conv, titulo) {
      const envios = await h.repo.createHandoffEnvios([
        {
          planSlug: lote,
          planTitulo: titulo,
          projectId: h.projectId,
          projectCwd: h.cwd,
          conversationId: conv,
          conversationTitle: titulo,
          arquivo: '2026-10-06-01.md',
          ordem: 1,
          loteId: lote,
          conteudo: `Prompt 1 de ${titulo}`,
          entregas: [{ etapaId: 'a1', etapaTitulo: 'Etapa a1', estimativaPlano: 30 }]
        }
      ])
      h.tracker.attach(conv, h.cwd)
      h.tracker.onRegistered(envios)
      await service.addPlan(envios)
    },
    gate: async (conv) => service.gate(conv, await h.repo.listHandoffEnvios({ conversationId: conv }), false),
    view: (lote) => snapshot?.folders.flatMap((f) => f.plans).find((p) => p.loteId === lote)
  }
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

describe('a pasta suja: o plano começa sozinho se o usuário não fizer nada', () => {
  it('segura, avisa uma vez só e mostra a hora; perguntar de novo não recomeça a contagem', async () => {
    const s = await setup(PROJECT_AUTO_START_MS)
    await s.plan('la', 'conv-a', 'Plano A')
    expect(await s.gate('conv-a')).toMatchObject({ kind: 'hold', motivo: '2 arquivos sem commit nesta pasta' })
    const at = s.view('la')?.iniciaEm
    expect(Date.parse(at!) - s.h.now()).toBe(60_000)
    s.h.advance(5_000)
    await s.gate('conv-a')
    expect(s.view('la')?.iniciaEm).toBe(at)
    expect(s.announced).toEqual([
      'conv-a: O plano "Plano A" vai iniciar sozinho em 60 s: há 2 arquivos sem commit nesta pasta. Para impedir, abra a conversa e clique em "Não iniciar".'
    ])
  })

  it('no fim da contagem começa, e o 1º prompt leva a lista do que já estava sem commit', async () => {
    const s = await setup(30)
    await s.plan('la', 'conv-a', 'Plano A')
    expect((await s.gate('conv-a')).kind).toBe('hold')
    const decision = await vi.waitFor(async () => {
      const next = await s.gate('conv-a')
      if (next.kind !== 'next') throw new Error('ainda segurado')
      return next
    })
    expect(decision.envio.conteudo).toContain('já tinha 2 arquivos sem commit')
    expect(decision.envio.conteudo).toContain('- src/x.ts\n- src/y.ts')
    expect(decision.envio.conteudo).toMatch(/Prompt 1 de Plano A$/)
    expect(s.view('la')).toMatchObject({ sujo: null, comecarMesmoAssim: null })
    expect(s.view('la')?.iniciaEm).toBeUndefined()
    expect(s.announced).toHaveLength(1)
  })

  it('"Não iniciar" para a contagem e segura até o "Começar mesmo assim"', async () => {
    const s = await setup(60)
    await s.plan('la', 'conv-a', 'Plano A')
    await s.gate('conv-a')
    expect(await s.service.action('conv-a', 'segurar')).toEqual({ ok: true })
    await pause(120)
    expect((await s.gate('conv-a')).kind).toBe('hold')
    expect(s.view('la')).toMatchObject({ sujo: 2 })
    expect(s.view('la')?.iniciaEm).toBeUndefined()
    expect(s.announced).toHaveLength(1)
    await s.service.action('conv-a', 'comecar')
    expect((await s.gate('conv-a')).kind).toBe('next')
  })

  it('"Não iniciar" no instante em que a contagem acabou (o git ainda rodando) vale', async () => {
    const s = await setup(20)
    await s.plan('la', 'conv-a', 'Plano A')
    await s.gate('conv-a')
    let release!: () => void
    s.git.wait = new Promise((resolve) => (release = resolve))
    await pause(60)
    await s.service.action('conv-a', 'segurar')
    release()
    await pause(30)
    expect((await s.gate('conv-a')).kind).toBe('hold')
  })

  it('a pasta ficou limpa, ou a vez passou para outro plano: a contagem não vale mais', async () => {
    const limpa = await setup(PROJECT_AUTO_START_MS)
    await limpa.plan('la', 'conv-a', 'Plano A')
    await limpa.gate('conv-a')
    limpa.git.dirty = []
    expect(await limpa.gate('conv-a')).toMatchObject({ kind: 'next', envio: { conteudo: 'Prompt 1 de Plano A' } })
    expect(limpa.view('la')?.iniciaEm).toBeUndefined()

    const vez = await setup(60)
    await vez.plan('la', 'conv-a', 'Plano A')
    await vez.plan('lb', 'conv-b', 'Plano B')
    await vez.gate('conv-a')
    await vez.service.reorder(vez.h.cwd, ['lb', 'la'])
    await pause(120)
    expect((await vez.gate('conv-a')).kind).toBe('hold')
    expect(vez.view('la')?.iniciaEm).toBeUndefined()
  })
})

describe('ProjectAutoStart', () => {
  it('enquanto o fim da contagem é conferido, não começa outra', async () => {
    let release!: () => void
    const due = vi.fn(() => new Promise<void>((resolve) => (release = resolve)))
    const timer = new ProjectAutoStart({ now: () => 0, due, delayMs: 5 })
    expect(timer.start('la')).toBe(true)
    await vi.waitFor(() => expect(due).toHaveBeenCalledTimes(1))
    expect(timer.start('la')).toBe(false)
    release()
    await vi.waitFor(() => expect(timer.at('la')).toBeNull())
  })
})
