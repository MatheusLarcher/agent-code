// @vitest-environment node
// Os arquivos de exemplo do formato 1 (__fixtures__/backup-v1-*.zip) são a
// garantia de que toda versão futura do app continua lendo um backup feito
// hoje. Eles NÃO mudam junto com o código: se este teste quebrar, o leitor
// deixou de ler o formato 1 — conserte o leitor, não os arquivos.
//
// Regerar (só quando o formato 1 em si ganhar algo que precisa de exemplo):
//   AGENT_CODE_REGEN_BACKUP_FIXTURES=1 npx vitest run src/main/backup/fixtures.test.ts
// Eles saem do gerador de verdade com o dump falso e a instalação de mentira
// de generatorTestKit.ts: nenhum dado real nem segredo real.
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generateBackup } from './generator'
import { FORBIDDEN_VALUES, fakeDeps, fakeInstallation } from './generatorTestKit'
import { DATABASE_DUMP_PATH, isKnownItemType } from './manifest'
import { extractBackup, readBackupManifest, verifyBackup } from './zipReader'

const FIXTURES = join(__dirname, '__fixtures__')
const fixture = (archive: string): string => join(FIXTURES, `backup-v1-${archive}.zip`)
const regen = process.env.AGENT_CODE_REGEN_BACKUP_FIXTURES === '1'

let root = ''
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'agent-code-fixtures-'))
})
afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('arquivos de exemplo do formato 1', () => {
  it.runIf(regen)('regera os arquivos de exemplo', async () => {
    const sources = await fakeInstallation(join(root, 'instalacao'))
    for (const generated of await generateBackup(fakeDeps(sources, join(root, 'tmp')))) {
      await copyFile(generated.file, fixture(generated.archive))
    }
  })

  it('os dois abrem, o manifesto é do formato 1 e todo item confere', async () => {
    const ids = new Set<string>()
    for (const archive of ['conversas', 'restante'] as const) {
      const file = fixture(archive)
      const manifest = await readBackupManifest(file)
      expect(manifest).toMatchObject({ kind: 'agent-code-backup', formatVersion: 1, archive })
      ids.add(manifest.backupId)
      expect(manifest.items.length).toBeGreaterThan(3)
      expect(manifest.items.every((item) => isKnownItemType(item.type))).toBe(true)
      expect(manifest.database).toMatchObject({ path: DATABASE_DUMP_PATH })
      expect(manifest.contentHash).toMatch(/^[0-9a-f]{64}$/)

      const verified = await verifyBackup(file)
      expect(verified.items).toHaveLength(manifest.items.length)
      const out = join(root, `extraido-${archive}`)
      await extractBackup(file, out)
      for (const group of manifest.groups) {
        const keys = JSON.parse(await readFile(join(out, 'chaves', `${group}.json`), 'utf8')) as Record<string, { value: string }>
        for (const entry of Object.values(keys)) expect(typeof entry.value).toBe('string')
      }
      const bytes = (await readFile(file)).toString('latin1')
      for (const value of FORBIDDEN_VALUES) expect(bytes).not.toContain(value)
    }
    // Os dois são da mesma geração.
    expect(ids.size).toBe(1)
  })

  it('cada arquivo leva os grupos dele', async () => {
    expect((await readBackupManifest(fixture('conversas'))).groups).toEqual(['conversas'])
    const restante = await readBackupManifest(fixture('restante'))
    expect(restante.groups).toEqual(['memorias-cofre', 'extras'])
    expect(new Set(restante.items.map((item) => item.type))).toEqual(
      new Set(['banco', 'chaves', 'memorias', 'cofre', 'login-claude', 'skills', 'mcp', 'plugins'])
    )
  })
})
