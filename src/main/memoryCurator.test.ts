// @vitest-environment node
import { appendFile, mkdtemp, mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isRegisteredPersistedKey } from './persistence/keyRegistry'
import {
  CURATOR_CURSORS_KEY,
  CURATOR_INTERVAL_MS,
  CURATOR_MARKER,
  CURATOR_MODEL,
  CURATOR_STATE_KEY,
  memoryCuratorDelay,
  memoryCuratorPermission,
  runMemoryCuratorAgent,
  runMemoryCuratorOnce,
  stripInjectedText,
  type CuratorRunOptions
} from './memoryCurator'

const temps: string[] = []
async function temp(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), 'agent-code-curator-'))
  temps.push(path)
  return path
}

afterEach(async () => {
  await Promise.all(temps.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

const STAMP = '[Contexto do sistema: mensagem enviada por você em 11/12/2026 09:00 (America/Sao_Paulo).]'
const NOW = Date.now()
const iso = (offsetMs: number): string => new Date(NOW + offsetMs).toISOString()

/** Pedido como o app manda: carimbo, blocos injetados e o texto do usuário. */
function userLine(body: string, at = iso(-60_000), extra = ''): string {
  return JSON.stringify({
    type: 'user',
    timestamp: at,
    message: { role: 'user', content: `${STAMP}\n\n${extra}${body}` }
  })
}
function assistantLine(text: string, at = iso(-30_000)): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp: at,
    message: {
      role: 'assistant',
      content: [
        { type: 'text', text },
        { type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: 'x.ts', new_string: 'SEGREDO_DA_FERRAMENTA' } }
      ]
    }
  })
}
function toolResultLine(at = iso(-20_000)): string {
  return JSON.stringify({
    type: 'user',
    timestamp: at,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'SAIDA_DA_FERRAMENTA' }] }
  })
}
const jsonl = (...lines: string[]): string => lines.map((line) => `${line}\n`).join('')

interface Harness {
  root: string
  projects: string
  memories: string
  calls: Array<{ transcript: string; sources: string[]; batch: number; batches: number }>
  store: { value: string | null }
  run: (extra?: Partial<CuratorRunOptions>) => ReturnType<typeof runMemoryCuratorOnce>
}

async function harness(): Promise<Harness> {
  const root = await temp()
  const projects = join(root, 'projects')
  const memories = join(root, 'memories')
  await mkdir(join(projects, 'encoded'), { recursive: true })
  await mkdir(memories)
  const calls: Harness['calls'] = []
  const store = { value: null as string | null }
  const run: Harness['run'] = (extra = {}) =>
    runMemoryCuratorOnce({
      now: NOW,
      projectsDirs: [projects],
      memoriesDir: memories,
      runAgent: async (args) => {
        calls.push({ transcript: args.transcript, sources: args.sources, batch: args.batch, batches: args.batches })
      },
      readCursors: async () => store.value,
      writeCursors: async (value) => {
        store.value = value
      },
      ...extra
    })
  return { root, projects, memories, calls, store, run }
}

describe('memory curator — origem e limpeza', () => {
  it('lê só conversas do Agent Code (com carimbo), em todas as pastas projects', async () => {
    const h = await harness()
    const accountProjects = join(h.root, 'claude-accounts', 'conta-2', 'projects', 'encoded')
    await mkdir(accountProjects, { recursive: true })
    const vscode = join(h.projects, 'encoded', 'vscode.jsonl')
    const app = join(h.projects, 'encoded', 'app.jsonl')
    const account = join(accountProjects, 'conta.jsonl')
    // Sessão do VS Code / terminal: pedido sem o carimbo do app.
    await writeFile(vscode, jsonl(JSON.stringify({ type: 'user', timestamp: iso(-60_000), message: { role: 'user', content: 'Pedido do VS Code' } })))
    await writeFile(app, jsonl(userLine('Pedido do app'), assistantLine('Feito.')))
    await writeFile(account, jsonl(userLine('Pedido da outra conta')))

    const result = await h.run({ projectsDirs: [h.projects, join(h.root, 'claude-accounts', 'conta-2', 'projects')] })

    expect(result).toEqual({ transcripts: 2, chunks: 1 })
    expect(h.calls).toHaveLength(1)
    expect(h.calls[0].sources.sort()).toEqual([account, app].sort())
    expect(h.calls[0].transcript).toContain('USER: Pedido do app')
    expect(h.calls[0].transcript).toContain('USER: Pedido da outra conta')
    expect(h.calls[0].transcript).not.toContain('VS Code')
  })

  it('tira carimbo, lembretes e blocos injetados; não leva ferramenta; corta o assistente', async () => {
    const h = await harness()
    const injected = [
      '[PERSISTENT_MEMORY_UPDATE]\nmemória velha\n[/PERSISTENT_MEMORY_UPDATE]\n\n',
      '[SKILLADO] Skills para este pedido: react-patterns\n',
      'Use a ferramenta Skill para ler as indicadas que ainda não estão abaixo nem no histórico.\n',
      '[SKILLADO: "react-patterns" carregada — siga este manual]\ncorpo da skill\n[/SKILLADO]\n\n',
      '[SKILL_CATALOG_UPDATE]\ncatálogo\n[/SKILL_CATALOG_UPDATE]\n\n',
      '[PROJECTS_ON_THIS_MACHINE]\nC:/projetos\n[/PROJECTS_ON_THIS_MACHINE]\n\n',
      '[OUTRAS_CONVERSAS]\nconversa vizinha\n[/OUTRAS_CONVERSAS]\n\n'
    ].join('')
    await writeFile(
      join(h.projects, 'encoded', 'session.jsonl'),
      jsonl(
        userLine('Use a API v2, não v1. <system-reminder>lembrete</system-reminder>', iso(-60_000), injected),
        assistantLine('A'.repeat(5_000)),
        toolResultLine()
      )
    )

    await h.run()

    const text = h.calls[0].transcript
    expect(text).toContain('USER: Use a API v2, não v1.')
    for (const leak of [
      'Contexto do sistema',
      'lembrete',
      'memória velha',
      'SKILLADO',
      'react-patterns',
      'corpo da skill',
      'catálogo',
      'C:/projetos',
      'conversa vizinha',
      'SEGREDO_DA_FERRAMENTA',
      'SAIDA_DA_FERRAMENTA'
    ]) {
      expect(text).not.toContain(leak)
    }
    const assistant = /ASSISTANT: (A+)/.exec(text)
    expect(assistant?.[1].length).toBe(1_500)
  })

  it('limpa o SKILLADO ligado pelo usuário e o carimbo mesmo fora do envelope', () => {
    expect(
      stripInjectedText(
        `${STAMP}\n\n[SKILLADO: "x" carregada (ligada pelo usuário) — siga este manual]\nmanual\n[/SKILLADO]\n\nPedido real`
      )
    ).toBe('Pedido real')
  })

  it('ignora transcrições do próprio curador', async () => {
    const h = await harness()
    await writeFile(join(h.projects, 'encoded', 'curator.jsonl'), jsonl(userLine(`${CURATOR_MARKER} trecho`)))
    expect(await h.run()).toEqual({ transcripts: 0, chunks: 0 })
    expect(h.calls).toHaveLength(0)
  })
})

describe('memory curator — cursor incremental e lotes', () => {
  it('na segunda passada manda só o novo, com a troca anterior como contexto', async () => {
    const h = await harness()
    const path = join(h.projects, 'encoded', 'session.jsonl')
    await writeFile(path, jsonl(userLine('Pedido antigo'), assistantLine('Resposta antiga'), toolResultLine()))

    expect(await h.run()).toEqual({ transcripts: 1, chunks: 1 })
    expect(JSON.parse(h.store.value!)).toEqual({ [path]: 3 })

    // Sem nada novo: nenhuma sessão.
    expect(await h.run()).toEqual({ transcripts: 0, chunks: 0 })
    // Só resposta do assistente, sem pedido novo: nenhuma sessão, cursor parado.
    await appendFile(path, jsonl(assistantLine('Complemento solto', iso(-10_000))))
    expect(await h.run()).toEqual({ transcripts: 0, chunks: 0 })
    expect(JSON.parse(h.store.value!)).toEqual({ [path]: 3 })

    await appendFile(path, jsonl(userLine('Pedido novo', iso(-5_000)), assistantLine('Resposta nova', iso(-4_000))))
    expect(await h.run()).toEqual({ transcripts: 1, chunks: 1 })
    expect(h.calls).toHaveLength(2)
    const [context, fresh] = h.calls[1].transcript.split('--- novo ---')
    expect(context).toContain('Pedido antigo')
    expect(context).toContain('Resposta antiga')
    expect(fresh).toContain('Complemento solto')
    expect(fresh).toContain('Pedido novo')
    expect(fresh).toContain('Resposta nova')
    expect(fresh).not.toContain('Pedido antigo')
    expect(JSON.parse(h.store.value!)).toEqual({ [path]: 6 })
  })

  it('não lê linha ainda sendo escrita (sem quebra final e JSON incompleto)', async () => {
    const h = await harness()
    const path = join(h.projects, 'encoded', 'session.jsonl')
    await writeFile(path, jsonl(userLine('Pedido')) + userLine('Pela metade').slice(0, 40))
    await h.run()
    expect(h.calls[0].transcript).not.toContain('Pela metade')
    expect(JSON.parse(h.store.value!)).toEqual({ [path]: 1 })
  })

  it('primeira passada começa na janela, sem reler o histórico antigo', async () => {
    const h = await harness()
    await writeFile(
      join(h.projects, 'encoded', 'session.jsonl'),
      jsonl(
        userLine('Pedido de semanas atrás', iso(-20 * CURATOR_INTERVAL_MS)),
        assistantLine('Resposta de semanas atrás', iso(-20 * CURATOR_INTERVAL_MS + 1_000)),
        userLine('Pedido de hoje')
      )
    )
    await h.run()
    const [context, fresh] = h.calls[0].transcript.split('--- novo ---')
    expect(context).toContain('Pedido de semanas atrás')
    expect(fresh).toContain('Pedido de hoje')
    expect(fresh).not.toContain('semanas atrás')
  })

  it('junta conversas pequenas e reparte em lotes de ~60k caracteres', async () => {
    const h = await harness()
    for (let index = 0; index < 3; index++) {
      await writeFile(join(h.projects, 'encoded', `s${index}.jsonl`), jsonl(userLine(`${index}`.repeat(7_000))))
    }
    for (let index = 0; index < 10; index++) {
      await writeFile(join(h.projects, 'encoded', `big${index}.jsonl`), jsonl(userLine(`B${index}`.repeat(4_000))))
    }
    const result = await h.run()
    expect(result.transcripts).toBe(13)
    expect(result.chunks).toBe(h.calls.length)
    expect(h.calls.length).toBeLessThan(13)
    expect(h.calls.length).toBeGreaterThan(1)
    for (const call of h.calls) expect(call.transcript.length).toBeLessThanOrEqual(62_000)
    expect(h.calls.map((call) => call.batches)).toEqual(h.calls.map(() => h.calls.length))
  })

  it('erro numa sessão para a passada, guarda o que já foi feito e retoma depois', async () => {
    const h = await harness()
    const first = join(h.projects, 'encoded', 'first.jsonl')
    const second = join(h.projects, 'encoded', 'second.jsonl')
    await writeFile(first, jsonl(userLine('A'.repeat(7_000))))
    await writeFile(second, jsonl(userLine('B'.repeat(7_000))))
    // Ordem por mtime: first antes de second.
    await utimes(first, (NOW - 120_000) / 1000, (NOW - 120_000) / 1000)
    await utimes(second, (NOW - 60_000) / 1000, (NOW - 60_000) / 1000)
    const failing = vi.fn(async (args: { sources: string[] }) => {
      if (args.sources.includes(second)) throw new Error('rate_limit')
    })

    // As duas cabem num lote só: o erro derruba o lote inteiro e nada avança.
    await expect(h.run({ runAgent: failing })).rejects.toThrow('rate_limit')
    expect(h.store.value).toBeNull()

    // A primeira cresce até ocupar um lote sozinha: ela fica salva, a segunda volta depois.
    const longTurns = Array.from({ length: 8 }, (_, index) => userLine(`${index}`.repeat(7_000)))
    await writeFile(first, jsonl(...longTurns))
    await utimes(first, (NOW - 120_000) / 1000, (NOW - 120_000) / 1000)
    await expect(h.run({ runAgent: failing })).rejects.toThrow('rate_limit')
    expect(JSON.parse(h.store.value!)).toEqual({ [first]: 8 })

    const resumed = await h.run()
    expect(resumed).toEqual({ transcripts: 1, chunks: 1 })
    expect(h.calls.at(-1)!.sources).toEqual([second])
    expect(JSON.parse(h.store.value!)).toEqual({ [first]: 8, [second]: 1 })
    expect(failing).toHaveBeenCalledTimes(3)
  })

  it('poda cursor de transcrição que sumiu e tolera cursor corrompido', async () => {
    const h = await harness()
    const path = join(h.projects, 'encoded', 'session.jsonl')
    await writeFile(path, jsonl(userLine('Pedido')))
    h.store.value = JSON.stringify({ '/apagado.jsonl': 9 })
    await h.run()
    expect(JSON.parse(h.store.value!)).toEqual({ [path]: 1 })

    h.store.value = 'não é json'
    await appendFile(path, jsonl(userLine('Outro', iso(-1_000))))
    await expect(h.run()).resolves.toMatchObject({ chunks: 1 })
  })

  it('usa o Haiku, não o modelo da conversa', () => {
    expect(CURATOR_MODEL).toBe('claude-haiku-5-5')
  })

  // Os testes acima injetam readCursors/readCheckpoint; sem o cadastro, o curador real
  // morre na primeira leitura ("Chave persistente sem escopo declarado").
  it('as chaves do curador estão no registro de chaves persistentes', () => {
    expect(isRegisteredPersistedKey(CURATOR_CURSORS_KEY)).toBe(true)
    expect(isRegisteredPersistedKey(CURATOR_STATE_KEY)).toBe(true)
  })
})

describe('memory curator — agendamento e isolamento', () => {
  it('computes daily catch-up delay without a negative timer', () => {
    expect(memoryCuratorDelay(1_000, 1_000 + CURATOR_INTERVAL_MS + 5)).toBe(0)
    expect(memoryCuratorDelay(1_000, 2_000)).toBe(CURATOR_INTERVAL_MS - 1_000)
  })

  it('does not start an agent when there is no recent conversation', async () => {
    const h = await harness()
    const result = await h.run({ projectsDirs: [join(h.root, 'missing')] })
    expect(result).toEqual({ transcripts: 0, chunks: 0 })
    expect(h.calls).toHaveLength(0)
  })

  it('catches up transcripts older than 24h when the app skipped a few days', async () => {
    const h = await harness()
    const threeDaysAgo = NOW - 3 * CURATOR_INTERVAL_MS
    const stale = join(h.projects, 'encoded', 'three-days-ago.jsonl')
    await writeFile(stale, jsonl(userLine('Use a API v2, não v1.', new Date(threeDaysAgo).toISOString())))
    await utimes(stale, threeDaysAgo / 1000, threeDaysAgo / 1000)

    // A fixed 24h lookback from `now` would miss this transcript entirely;
    // `lastRunAt` (the scheduler was last run 3 days ago) must catch it up.
    expect(await h.run()).toEqual({ transcripts: 0, chunks: 0 })
    expect(await h.run({ lastRunAt: threeDaysAgo - 1_000 })).toEqual({ transcripts: 1, chunks: 1 })
    expect(h.calls).toHaveLength(1)
  })

  it.skipIf(process.env['MEMORY_CURATOR_LIVE'] !== '1')(
    'live: a real isolated SDK session creates a feedback memory from a synthetic correction',
    async () => {
      const memories = await temp()
      await writeFile(join(memories, 'MEMORY.md'), '# Memórias\n')
      await runMemoryCuratorAgent({
        memoriesDir: memories,
        sources: ['synthetic-live-probe.jsonl'],
        batch: 1,
        batches: 1,
        transcript: [
          'Fonte: synthetic-live-probe.jsonl',
          'ASSISTANT: A biblioteca fictícia ZephyrQueue usa connectLegacy().',
          'USER: Isso está desatualizado e foi o que causou o erro. Desde a versão 9, use connect({ transport: "stream" }).',
          'ASSISTANT: Corrigi para connect({ transport: "stream" }) em client.ts.'
        ].join('\n\n')
      })
      const files = await import('node:fs/promises').then((fs) => fs.readdir(memories))
      const memoryFiles = files.filter((name) => name.endsWith('.md') && name !== 'MEMORY.md')
      expect(memoryFiles.length).toBeGreaterThan(0)
      const memory = await readFile(join(memories, memoryFiles[0]), 'utf8')
      expect(memory).toContain('metadata:')
      expect(memory).toContain('type: feedback')
      expect(memory).toMatch(/Why:/i)
      expect(memory).toMatch(/How to apply:/i)
      expect(memory).toMatch(/Fix applied:/i)
    },
    180_000
  )

  it('não remenda o MEMORY.md por fora do serviço de memória', async () => {
    const h = await harness()
    await writeFile(join(h.projects, 'encoded', 'session.jsonl'), jsonl(userLine('Use a API v2, não v1.')))
    const original = '# Memórias\n\n- [Antiga](antiga.md) — manter\n'
    await writeFile(join(h.memories, 'MEMORY.md'), original)

    await expect(h.run()).resolves.toEqual({ transcripts: 1, chunks: 1 })
    // O índice é projeção do banco: sem serviço ligado, o curador não inventa linha.
    expect(await readFile(join(h.memories, 'MEMORY.md'), 'utf8')).toBe(original)
  })

  it('nega escrita direta e libera só leitura e as ferramentas de memória', async () => {
    const root = await temp()
    const memories = join(root, 'memories')
    await mkdir(memories)
    const existing = join(memories, 'MEMORY.md')
    await writeFile(existing, '# Memórias')

    await expect(memoryCuratorPermission(memories, 'Write', { file_path: join(memories, 'nova.md') }))
      .resolves.toMatchObject({ behavior: 'deny' })
    await expect(memoryCuratorPermission(memories, 'Edit', { file_path: existing }))
      .resolves.toMatchObject({ behavior: 'deny' })
    await expect(memoryCuratorPermission(memories, 'mcp__memory__memory_propose', { op: 'create' }))
      .resolves.toMatchObject({ behavior: 'allow' })
    await expect(memoryCuratorPermission(memories, 'Read', { file_path: existing }))
      .resolves.toMatchObject({ behavior: 'allow' })
    await expect(memoryCuratorPermission(memories, 'Read', { file_path: join(root, 'fora.txt') }))
      .resolves.toMatchObject({ behavior: 'deny' })
    await expect(memoryCuratorPermission(memories, 'Glob', { pattern: join(root, '*.md') }))
      .resolves.toMatchObject({ behavior: 'deny' })
    await expect(memoryCuratorPermission(memories, 'Bash', { command: 'rm x' }))
      .resolves.toMatchObject({ behavior: 'deny' })
  })
})
