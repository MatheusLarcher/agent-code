// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { codeOf } from './backupTestHarness'
import { generateBackup, type GeneratedArchive } from './generator'
import { FORBIDDEN_VALUES, fakeDeps, fakeDumper, fakeInstallation } from './generatorTestKit'
import { KEY_INVENTORY } from './keyInventory'
import { BACKUP_FORMAT_VERSION, DATABASE_DUMP_PATH, MANIFEST_PATH, README_PATH } from './manifest'
import { readmeText } from './readme'
import { extractBackup, readBackupManifest, verifyBackup } from './zipReader'

/** Sem PostgreSQL: o dump é falso (generatorTestKit.ts). Tudo mora numa pasta temporária. */

let root = ''
let seq = 0
const fresh = async (name: string): Promise<string> => {
  const dir = join(root, `${name}-${(seq += 1)}`)
  await mkdir(dir, { recursive: true })
  return dir
}
const sha = (data: Buffer): string => createHash('sha256').update(data).digest('hex')
const hasUnzip = (() => {
  try {
    execFileSync('unzip', ['-v'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

let sources: Awaited<ReturnType<typeof fakeInstallation>>
let first: GeneratedArchive[]
let tempDir = ''
const byArchive = (list: GeneratedArchive[], archive: string): GeneratedArchive => list.find((item) => item.archive === archive)!

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'agent-code-gerador-'))
  sources = await fakeInstallation(join(root, 'instalacao'))
  tempDir = await fresh('tmp')
  first = await generateBackup(fakeDeps(sources, tempDir))
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('gerador do backup (dump falso)', () => {
  it('gera conversas e restante, cada um com manifesto (formato 1), LEIA-ME e os hashes certos', async () => {
    expect(first.map((item) => item.archive)).toEqual(['conversas', 'restante'])
    expect(new Set(first.map((item) => item.manifest.backupId)).size).toBe(1)
    for (const generated of first) {
      expect(generated.file.startsWith(tempDir)).toBe(true)
      const manifest = await readBackupManifest(generated.file)
      expect(manifest).toEqual(generated.manifest)
      expect(manifest.formatVersion).toBe(BACKUP_FORMAT_VERSION)
      expect(manifest.formatVersion).toBe(1)
      expect(manifest.database).toMatchObject({ path: DATABASE_DUMP_PATH, schemaVersion: 42 })
      expect((await verifyBackup(generated.file)).items).toHaveLength(manifest.items.length)

      const out = await fresh(`extraido-${generated.archive}`)
      await extractBackup(generated.file, out)
      for (const item of manifest.items) {
        const data = await readFile(join(out, ...item.path.split('/')))
        expect({ path: item.path, size: data.length, sha256: sha(data) }).toEqual({ path: item.path, size: item.size, sha256: item.sha256 })
        expect(item.type).toBeTruthy()
        expect(manifest.groups).toContain(item.group)
      }
    }
    expect(byArchive(first, 'conversas').manifest.groups).toEqual(['conversas'])
    expect(byArchive(first, 'restante').manifest.groups).toEqual(['memorias-cofre', 'extras'])
    const paths = (archive: string): string[] => byArchive(first, archive).manifest.items.map((item) => item.path).sort()
    expect(paths('conversas')).toEqual([
      'anexos/c1/nota.txt',
      'banco/banco.dump',
      'chaves/conversas.json',
      'icones-projeto/a.svg',
      'planos/p1/plano.md',
      'po-chat/projeto-a.jsonl',
      'scrum-chat.jsonl'
    ])
    expect(paths('restante')).toEqual([
      'banco/banco.dump',
      'chaves/extras.json',
      'chaves/memorias-cofre.json',
      'cofre/secret-vault.json',
      'extras/mcp.json',
      'extras/plugins.json',
      'extras/skills/minha-skill/SKILL.md',
      'login-claude/contas/conta-1/.credentials.json',
      'login-claude/padrao/.credentials.json',
      'memorias/MEMORY.md',
      'memorias/user/perfil.md'
    ])
    // O dump temporário não fica para trás; só os dois zips.
    expect((await readdir(tempDir)).sort()).toEqual(first.map((item) => item.file.slice(tempDir.length + 1)).sort())
  })

  it.skipIf(!hasUnzip)('o unzip comum abre os dois e acha manifest.json e LEIA-ME.txt', () => {
    for (const generated of first) {
      execFileSync('unzip', ['-tq', generated.file], { stdio: 'pipe' })
      const listing = execFileSync('unzip', ['-Z1', generated.file], { encoding: 'utf8' }).split('\n')
      expect(listing).toContain(MANIFEST_PATH)
      expect(listing).toContain(README_PATH)
      const manifest = JSON.parse(execFileSync('unzip', ['-p', generated.file, MANIFEST_PATH], { encoding: 'utf8' })) as { formatVersion: number }
      expect(manifest.formatVersion).toBe(1)
    }
  })

  it('chaves por grupo: segredos decifrados e marcados; pareamento e chaves "fora" ausentes', async () => {
    const outs: Record<string, string> = {}
    for (const generated of first) {
      outs[generated.archive] = await fresh(`chaves-${generated.archive}`)
      await extractBackup(generated.file, outs[generated.archive])
    }
    const read = async (group: string): Promise<Record<string, { value: string; secret?: boolean }>> => {
      const out = outs[group === 'conversas' ? 'conversas' : 'restante']
      return JSON.parse(await readFile(join(out, 'chaves', `${group}.json`), 'utf8')) as Record<string, { value: string; secret?: boolean }>
    }
    const memorias = await read('memorias-cofre')
    expect(memorias).toEqual({
      codexAuth: { value: '{"tokens":"ficticio-codex"}', secret: true },
      'config.ollama.apiKey': { value: '"chave-ficticia-ollama"', secret: true },
      'config.voice.voice': { value: '"voz-de-exemplo"' }
    })
    expect(await read('extras')).toEqual({ 'config.skillCatalog.tiered': { value: 'true' } })
    expect(await read('conversas')).toEqual({ 'agentcode.po-authorizations.v1': { value: '{"projeto-a":true}' } })
    const all = { ...memorias, ...(await read('extras')), ...(await read('conversas')) }
    for (const key of Object.keys(all)) expect(KEY_INVENTORY[key as keyof typeof KEY_INVENTORY]).toMatchObject({ kind: 'dado' })
    for (const key of ['config.remoteToken', 'config.remoteEnabled', 'config.chromeBridgeToken', 'agentcode.claude-account-credentials.v1']) {
      expect(all, key).not.toHaveProperty(key)
    }
  })

  it('nenhum arquivo leva o pareamento, a chave selada, o que é "fora" nem o e-mail da conta', async () => {
    for (const generated of first) {
      const out = await fresh(`varredura-${generated.archive}`)
      await extractBackup(generated.file, out)
      const texts = [
        (await readFile(generated.file)).toString('latin1'),
        JSON.stringify(generated.manifest),
        ...(await Promise.all(generated.manifest.items.map((item) => readFile(join(out, ...item.path.split('/')), 'utf8'))))
      ]
      for (const value of FORBIDDEN_VALUES) for (const text of texts) expect(text).not.toContain(value)
    }
  })

  it('só as skills do usuário: as do app (bundled) e as semeadas ficam de fora', () => {
    const skills = byArchive(first, 'restante').manifest.items.filter((item) => item.type === 'skills')
    expect(skills.map((item) => [item.path, item.group])).toEqual([['extras/skills/minha-skill/SKILL.md', 'extras']])
  })

  it('o LEIA-ME não ensina a abrir o cofre e não traz e-mail', () => {
    for (const generated of first) {
      const { createdAt, machine, appVersion } = generated.manifest
      const text = readmeText(generated.archive, { createdAt, machine, appVersion }).toString('utf8')
      expect(text).toContain('BACKUP DO AGENT CODE')
      expect(text).toContain(createdAt)
      expect(text).not.toMatch(/@/)
      expect(text).not.toMatch(/frase|abrir o cofre|desbloque|senha do cofre/i)
      // O que está no zip é exatamente este texto.
      if (hasUnzip) expect(execFileSync('unzip', ['-p', generated.file, README_PATH], { encoding: 'utf8' })).toBe(text)
    }
  })

  it('contentHash: igual sem mudança (mesmo com outro backupId e createdAt); muda quando uma memória muda', async () => {
    const dir = await fresh('hash')
    const second = await generateBackup(fakeDeps(sources, dir))
    for (const archive of ['conversas', 'restante']) {
      const a = byArchive(first, archive).manifest
      const b = byArchive(second, archive).manifest
      expect(b.backupId).not.toBe(a.backupId)
      expect(b.createdAt).not.toBe(a.createdAt)
      // O dump tem bytes novos a cada geração (como o cabeçalho do pg_dump), mas o conteúdo é o mesmo.
      const dumpSha = (m: typeof a): string => m.items.find((item) => item.path === DATABASE_DUMP_PATH)!.sha256
      expect(dumpSha(b)).not.toBe(dumpSha(a))
      expect(b.contentHash).toBe(a.contentHash)
    }
    const memory = join(sources.roots.dados, 'memories', 'user', 'perfil.md')
    const before = await readFile(memory)
    await writeFile(memory, '# Perfil\n\nAgora gosta de respostas longas.\n')
    try {
      const third = await generateBackup(fakeDeps(sources, await fresh('hash')))
      expect(byArchive(third, 'restante').manifest.contentHash).not.toBe(byArchive(first, 'restante').manifest.contentHash)
      expect(byArchive(third, 'conversas').manifest.contentHash).toBe(byArchive(first, 'conversas').manifest.contentHash)
    } finally {
      await writeFile(memory, before)
    }
  })

  it('archives: dá para gerar só um dos dois', async () => {
    const dir = await fresh('so-um')
    const only = await generateBackup(fakeDeps(sources, dir), { archives: ['restante'] })
    expect(only.map((item) => item.archive)).toEqual(['restante'])
    expect(await readdir(dir)).toHaveLength(1)
  })

  it('sem banco pronto: SEM_BANCO e nada criado', async () => {
    const dir = join(root, 'sem-banco')
    expect(await codeOf(generateBackup(fakeDeps(sources, dir, { database: async () => null })))).toBe('SEM_BANCO')
    expect(existsSync(dir)).toBe(false)
  })
})

describe('gerador: cancelamento e falha apagam tudo o que a geração criou', () => {
  const leftovers = async (dir: string): Promise<string[]> => (existsSync(dir) ? readdir(dir) : [])

  it('cancelado durante o dump do segundo arquivo: o primeiro zip, já pronto, também some', async () => {
    const dir = await fresh('cancela')
    await writeFile(join(dir, 'de-outra-geracao.zip'), 'não é desta geração')
    const controller = new AbortController()
    const dump = fakeDumper({ before: (request) => (request.archive === 'restante' ? controller.abort() : undefined) })
    const running = generateBackup(fakeDeps(sources, dir, { dump }), { signal: controller.signal })
    expect(await codeOf(running)).toBe('CANCELADO')
    expect(dump.calls.map((call) => call.archive)).toEqual(['conversas', 'restante'])
    expect(await leftovers(dir)).toEqual(['de-outra-geracao.zip'])
  })

  it('cancelado no meio do zip (lendo os arquivos): nada fica', async () => {
    const dir = await fresh('cancela-zip')
    const controller = new AbortController()
    let reads = 0
    const deps = fakeDeps(sources, dir, {
      readKey: async (key) => {
        // A primeira chave do segundo arquivo: o zip dele já está aberto.
        if (++reads === 2) controller.abort()
        return key === 'config.voice.voice' ? '"voz"' : null
      }
    })
    expect(await codeOf(generateBackup(deps, { signal: controller.signal }))).toBe('CANCELADO')
    expect(await leftovers(dir)).toEqual([])
  })

  it('cancelado antes de começar: rejeita sem chamar o dump', async () => {
    const dir = await fresh('cancela-antes')
    const dump = fakeDumper()
    expect(await codeOf(generateBackup(fakeDeps(sources, dir, { dump }), { signal: AbortSignal.abort() }))).toBe('CANCELADO')
    expect(dump.calls).toEqual([])
  })

  it('falha no dump do segundo arquivo: o erro sobe como veio e nada fica', async () => {
    const dir = await fresh('falha-dump')
    const dump = fakeDumper({
      before: (request) => {
        if (request.archive === 'restante') throw new Error('pg_dump falhou (de mentira)')
      }
    })
    await expect(generateBackup(fakeDeps(sources, dir, { dump }))).rejects.toThrow('pg_dump falhou (de mentira)')
    expect(await leftovers(dir)).toEqual([])
  })

  it('falha com o zip aberto (leitura de uma chave estoura): nada fica', async () => {
    const dir = await fresh('falha-zip')
    const deps = fakeDeps(sources, dir, {
      readKey: async (key) => {
        if (key === 'codexAuth') throw new Error('config.db travado (de mentira)')
        return null
      }
    })
    await expect(generateBackup(deps)).rejects.toThrow('config.db travado (de mentira)')
    expect(await leftovers(dir)).toEqual([])
  })
})
