// @vitest-environment node
// A restauração contra um PostgreSQL de verdade: cluster descartável numa pasta
// temporária, um backup gerado pelo gerador real e a volta por grupo, com falha
// forçada em cada fase. Ligado por AGENT_CODE_LOCAL_PG_BIN; sem ela, pulado.
//
//   AGENT_CODE_LOCAL_PG_BIN=out/postgres/bin npx vitest run src/main/backup/restore/restore.live.test.ts
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { Client, escapeIdentifier } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { BackupGroupId } from '../../../shared/backup'
import type { PostgresConnectionDraft } from '../../../shared/ipc'
import { BootstrapStore, POSTGRES_DATABASE } from '../../persistence/bootstrapStore'
import { LocalPostgres } from '../../persistence/localPostgres'
import { postgresClientConfig, provisionPostgres } from '../../persistence/postgresProvisioning'
import { PostgresRepository } from '../../persistence/postgresRepository'
import { prepareConversation } from '../../persistence/writeQueue/conversationPrepare'
import type { BackupSources } from '../collect'
import { generateBackup, type GeneratedArchive } from '../generator'
import { FAKE_KEYS, b64, fakeDeps, fakeInstallation, put } from '../generatorTestKit'
import { restoreBackup } from './restore'
import { RestoreError, type RestoreDeps, type RestorePhase } from './types'

const binDir = process.env.AGENT_CODE_LOCAL_PG_BIN ? resolve(process.env.AGENT_CODE_LOCAL_PG_BIN) : ''
const secureStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value, 'utf8'),
  decryptString: (value: Buffer) => value.toString('utf8')
}
const PROJECT_ID = randomUUID()
const CWD = '/tmp/projeto-de-exemplo'
const CHECKED_TABLES = ['conversations', 'board_items', 'memory_entries', 'projects', 'project_devices', 'installations']

interface Pc {
  server: LocalPostgres
  draft: PostgresConnectionDraft
  repo: PostgresRepository
  installationId: string
  sources: BackupSources
  keys: Map<string, string>
}

describe.skipIf(!binDir)('restauração com PostgreSQL de verdade', () => {
  let root: string
  let pc: Pc
  let novo: Pc
  let backup: GeneratedArchive[]

  async function startPc(name: string, port: number): Promise<Pc> {
    const bootstrap = new BootstrapStore(join(root, name, 'userdata'), secureStorage)
    await bootstrap.saveLocalPort(port)
    const server = new LocalPostgres(() => ({ binDir, dataDir: join(root, name, 'pgdata'), logFile: join(root, name, 'postgres.log') }))
    const draft = await server.ensure(bootstrap)
    const installationId = randomUUID()
    const provisioned = await provisionPostgres(draft, installationId, 'test')
    const repo = new PostgresRepository(provisioned.pool, postgresClientConfig(draft, POSTGRES_DATABASE), installationId, 'test')
    await repo.initialize()
    const sources = await fakeInstallation(join(root, name, 'instalacao'))
    return { server, draft, repo, installationId, sources, keys: new Map(Object.entries(FAKE_KEYS)) }
  }

  async function query<T extends object>(target: Pc, sql: string, database: string = POSTGRES_DATABASE): Promise<T[]> {
    const client = new Client(postgresClientConfig(target.draft, database))
    await client.connect()
    try {
      return (await client.query<T>(sql)).rows
    } finally {
      await client.end()
    }
  }

  async function writeConversation(target: Pc, id: string, text: string): Promise<void> {
    const doc = { id, title: id, cwd: CWD, createdAt: 1, updatedAt: 2, projectId: PROJECT_ID, projectSignature: 'sig', messages: [{ kind: 'user', id: 'm1', text }] }
    await target.repo.writeConversation({ id, prepared: prepareConversation(doc, 'shared') })
  }

  /** O conteúdo das tabelas e das pastas, para comparar antes e depois. */
  async function snapshot(target: Pc): Promise<Record<string, string>> {
    const out: Record<string, string> = {}
    for (const table of CHECKED_TABLES) {
      const [row] = await query<{ h: string | null; n: string }>(
        target,
        `SELECT md5(string_agg(t::text, '|' ORDER BY t::text)) AS h, count(*)::text AS n FROM public.${escapeIdentifier(table)} t`
      )
      out[`tabela:${table}`] = `${row.n}:${row.h}`
    }
    const base = join(target.sources.roots.dados, '..')
    const walk = async (dir: string): Promise<void> => {
      for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) await walk(path)
        else out[`arquivo:${relative(base, path)}`] = createHash('sha256').update(await readFile(path)).digest('hex')
      }
    }
    await walk(base)
    for (const [key, value] of target.keys) out[`chave:${key}`] = value
    return out
  }

  function deps(target: Pc, extra: Partial<RestoreDeps> = {}): RestoreDeps {
    return {
      workDir: () => join(root, 'trabalho', randomUUID()),
      backupKey: () => null,
      appVersion: 'test',
      installationId: () => target.installationId,
      sources: () => target.sources,
      assertIdle: () => undefined,
      createSafetyBackup: async () => [join(root, 'antes.zip')],
      cancelBackupRoutine: () => undefined,
      resumeBackupRoutine: () => undefined,
      isCloud: async () => false,
      drainAndHold: async () => undefined,
      release: () => undefined,
      detach: async () => undefined,
      reopen: async () => undefined,
      database: async () => ({ draft: target.draft }),
      binDir: () => binDir,
      readKey: async (key) => target.keys.get(key) ?? null,
      writeKey: async (key, raw) => {
        if (raw === null) target.keys.delete(key)
        else target.keys.set(key, raw)
      },
      secrets: { encrypt: (text) => b64(text) },
      setPending: () => undefined,
      relaunch: () => undefined,
      commandExists: async () => false,
      log: (line) => { if (process.env.RESTORE_DEBUG) console.log(line) },
      ...extra
    }
  }

  const files = (): string[] => backup.map((item) => item.file)
  const restore = (target: Pc, groups: BackupGroupId[], extra: Partial<RestoreDeps> = {}) =>
    restoreBackup(deps(target, extra), { files: files(), groups })

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'agent-code-restauracao-live-'))
    pc = await startPc('pc', 46_642)
    await writeConversation(pc, 'c1', 'primeira')
    await writeConversation(pc, 'c2', 'segunda')
    await pc.repo.createBoardPoItem({ projectId: PROJECT_ID, projectCwd: CWD, conversationId: 'c1', title: 'cartão', status: 'pending', reason: 'teste' })
    await pc.repo.writeMemoryEntry({ relPath: 'user/perfil.md', title: 'Perfil', hook: 'quem é', scope: 'user', body: 'Curto.', status: 'active', expectedRevision: 0 })
    backup = await generateBackup(
      fakeDeps(pc.sources, join(root, 'tmp-gerador'), {
        database: async () => ({ draft: pc.draft }),
        binDir: () => binDir,
        dump: undefined,
        installationId: () => pc.installationId,
        readKey: async (key) => pc.keys.get(key) ?? null
      })
    )
    novo = await startPc('novo', 46_652)
  }, 300_000)

  afterAll(async () => {
    for (const target of [pc, novo]) {
      await target?.repo.close().catch(() => undefined)
      await target?.server.stop().catch(() => undefined)
    }
    if (root) await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }, 120_000)

  /** Muda o PC depois do backup: conversa nova, memória mudada, anexo e skill novos, chave trocada. */
  async function mutate(target: Pc, tag: string): Promise<void> {
    await writeConversation(target, `depois-${tag}`, 'feita depois do backup')
    await put(target.sources.roots.userData, `attachments/novo-${tag}.txt`, 'anexo novo')
    await put(target.sources.roots.dados, `memories/user/novo-${tag}.md`, 'memória nova')
    await put(target.sources.roots.dados, `skills/skill-${tag}/SKILL.md`, '---\nname: x\n---\n')
    target.keys.set('config.voice.voice', `"voz-${tag}"`)
  }

  const phases: RestorePhase[] = ['verificar', 'seguranca', 'extrair', 'banco-auxiliar', 'chaves', 'pastas', 'travar', 'banco-copia']
  for (const phase of phases) {
    it(`falha forçada em "${phase}": banco, pastas e chaves ficam idênticos`, async () => {
      await mutate(pc, phase)
      const before = await snapshot(pc)
      const error = await restore(pc, ['conversas', 'memorias-cofre', 'extras'], {
        failAt: (at) => {
          if (at === phase) throw new Error(`falha em ${at}`)
        }
      }).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(RestoreError)
      expect(await snapshot(pc)).toEqual(before)
      const aux = await query<{ datname: string }>(pc, "SELECT datname FROM pg_database WHERE datname LIKE 'agentcode_restauracao%'", 'postgres')
      expect(aux).toEqual([])
    }, 120_000)
  }

  it('restaurar só Conversas: as conversas voltam e as memórias de depois ficam', async () => {
    await pc.repo.writeMemoryEntry({ relPath: 'user/perfil.md', title: 'Perfil', hook: 'quem é', scope: 'user', body: 'Mudou.', status: 'active', expectedRevision: 1 })
    const result = await restore(pc, ['conversas'])
    expect(result.relaunch).toBe(true)
    const ids = (await query<{ id: string }>(pc, 'SELECT conversation_id AS id FROM conversations ORDER BY 1')).map((row) => row.id)
    expect(ids).toEqual(['c1', 'c2'])
    expect((await query(pc, 'SELECT 1 FROM board_items')).length).toBe(1)
    const [memory] = await query<{ body: string }>(pc, "SELECT body FROM memory_entries WHERE rel_path = 'user/perfil.md'")
    expect(memory.body).toBe('Mudou.')
    // Os anexos voltam a ser só os do backup; as memórias (outro grupo) não mexem.
    expect(await readdir(join(pc.sources.roots.userData, 'attachments'))).toEqual(['c1'])
    expect((await readdir(join(pc.sources.roots.dados, 'memories', 'user'))).some((name) => name.startsWith('novo-'))).toBe(true)
  }, 120_000)

  it('restaurar só Memórias e cofre: as conversas de depois ficam', async () => {
    await writeConversation(pc, 'depois-memorias', 'feita depois do backup')
    await pc.repo.writeMemoryEntry({ relPath: 'user/perfil.md', title: 'Perfil', hook: 'quem é', scope: 'user', body: 'Outra.', status: 'active', expectedRevision: 2 })
    pc.keys.set('config.voice.voice', '"voz-de-depois"')
    await restore(pc, ['memorias-cofre'])
    const ids = (await query<{ id: string }>(pc, 'SELECT conversation_id AS id FROM conversations ORDER BY 1')).map((row) => row.id)
    expect(ids).toContain('depois-memorias')
    const [memory] = await query<{ body: string }>(pc, "SELECT body FROM memory_entries WHERE rel_path = 'user/perfil.md'")
    expect(memory.body).toBe('Curto.')
    expect(pc.keys.get('config.voice.voice')).toBe(FAKE_KEYS['config.voice.voice'])
    expect(await readFile(join(pc.sources.roots.dados, 'memories', 'user', 'perfil.md'), 'utf8')).toContain('Gosta de respostas curtas.')
  }, 120_000)

  it('restaurar tudo num computador novo: dados, pastas, chaves e pendências', async () => {
    await rm(join(novo.sources.roots.dados, 'memories'), { recursive: true, force: true })
    await writeFile(join(novo.sources.claudeHome, '.credentials.json'), '{"token":"login-deste-pc"}')
    novo.keys.clear()
    const result = await restore(novo, ['conversas', 'memorias-cofre', 'extras'])
    expect(result.safetyFiles.length).toBeGreaterThan(0)
    const counts = Object.fromEntries(
      (
        await query<{ t: string; n: string }>(
          novo,
          "SELECT 'conversations' AS t, count(*)::text AS n FROM conversations UNION ALL SELECT 'memory_entries', count(*)::text FROM memory_entries UNION ALL SELECT 'board_items', count(*)::text FROM board_items"
        )
      ).map((row) => [row.t, Number(row.n)])
    )
    expect(counts).toEqual({ conversations: 2, memory_entries: 1, board_items: 1 })
    // A visão "deste computador" passou a ser da instalação nova.
    const owners = await query<{ id: string }>(novo, 'SELECT DISTINCT installation_id::text AS id FROM project_devices')
    expect(owners.map((row) => row.id)).toEqual([novo.installationId])
    expect(await readFile(join(novo.sources.roots.dados, 'memories', 'user', 'perfil.md'), 'utf8')).toContain('Gosta de respostas curtas.')
    // O login deste PC não foi trocado pelo do backup.
    expect(await readFile(join(novo.sources.claudeHome, '.credentials.json'), 'utf8')).toContain('login-deste-pc')
    // Segredo volta cifrado pelo "sistema" deste PC; chave comum volta como estava.
    expect(novo.keys.get('config.voice.voice')).toBe(FAKE_KEYS['config.voice.voice'])
    expect(novo.keys.get('config.ollama.apiKey')).toBe(FAKE_KEYS['config.ollama.apiKey'])
    // O plugin do backup vira pendência; o MCP por endereço, não.
    expect(result.pending.map((item) => item.id)).toEqual(['plugin:formatador@loja-exemplo'])
  }, 180_000)
})
