// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * A abertura do app (`initStore`) numa instância isolada: a pasta antiga do
 * ponteiro é copiada para a pasta local fixa e continua como estava.
 */

let root = ''

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: (name: string) => join(root, name === 'userData' ? 'userData' : name)
  }
}))

async function openStore(): Promise<typeof import('./store')> {
  vi.resetModules()
  const store = await import('./store')
  store.initStore()
  return store
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'agent-store-transicao-'))
  process.env['AGENT_CODE_DEV_DATA_DIR'] = root
})

afterEach(() => {
  delete process.env['AGENT_CODE_DEV_DATA_DIR']
  rmSync(root, { recursive: true, force: true })
})

function seedLegacy(): string {
  const legacy = join(root, 'OneDrive', 'agent-code')
  mkdirSync(join(legacy, 'memories', '2D'), { recursive: true })
  mkdirSync(join(legacy, 'skills', 'minha'), { recursive: true })
  mkdirSync(join(legacy, 'vault'), { recursive: true })
  mkdirSync(join(legacy, 'backups'), { recursive: true })
  writeFileSync(join(legacy, 'memories', 'MEMORY.md'), '- índice')
  writeFileSync(join(legacy, 'memories', '2D', 'fato.md'), 'um fato')
  writeFileSync(join(legacy, 'skills', 'minha', 'SKILL.md'), 'skill')
  writeFileSync(join(legacy, 'vault', 'secret-vault.json'), '{"v":1}')
  writeFileSync(join(legacy, 'backups', 'antigo.dump'), 'dump')
  mkdirSync(join(root, '.agent-code'), { recursive: true })
  writeFileSync(join(root, '.agent-code', 'location.json'), JSON.stringify({ cacheDir: legacy }))
  return legacy
}

const tree = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
    .sort()

describe('abertura do app com a pasta "Salvar dados" antiga', () => {
  it('copia para a pasta local fixa, passa a usá-la e não mexe na antiga nem no ponteiro', async () => {
    const legacy = seedLegacy()
    const before = tree(legacy)
    const store = await openStore()
    const info = store.getCacheInfo()
    const fixed = join(root, 'localappdata', 'agent-code', 'dados')

    expect(info.dir).toBe(fixed)
    expect(info.memoriesDir).toBe(join(fixed, 'memories'))
    expect(info.legacyDir).toBe(legacy)
    expect(info.transitionError).toBeNull()
    expect(readFileSync(join(fixed, 'memories', '2D', 'fato.md'), 'utf8')).toBe('um fato')
    expect(readFileSync(join(fixed, 'vault', 'secret-vault.json'), 'utf8')).toBe('{"v":1}')
    // Os backups antigos do banco não são copiados: ficam onde estão.
    expect(existsSync(join(fixed, 'backups'))).toBe(false)
    expect(tree(legacy)).toEqual(before)
    expect(JSON.parse(readFileSync(join(root, '.agent-code', 'location.json'), 'utf8'))).toEqual({ cacheDir: legacy })
    expect(store.takeTransitionLog().join('\n')).toContain('4 arquivo(s) copiados')
  })

  it('na segunda abertura não copia de novo: o que mudou na pasta antiga não volta', async () => {
    const legacy = seedLegacy()
    await openStore()
    const fixed = join(root, 'localappdata', 'agent-code', 'dados')
    writeFileSync(join(fixed, 'memories', 'nova.md'), 'criada depois')
    writeFileSync(join(legacy, 'memories', 'MEMORY.md'), '- mudou no outro PC')

    const store = await openStore()
    expect(store.getCacheInfo().dir).toBe(fixed)
    expect(store.getCacheInfo().legacyDir).toBe(legacy)
    expect(readFileSync(join(fixed, 'memories', 'MEMORY.md'), 'utf8')).toBe('- índice')
    expect(readFileSync(join(fixed, 'memories', 'nova.md'), 'utf8')).toBe('criada depois')
  })

  it('instalação nova: nasce direto na pasta local, sem ponteiro e sem pasta antiga', async () => {
    const store = await openStore()
    const info = store.getCacheInfo()
    expect(info.dir).toBe(join(root, 'localappdata', 'agent-code', 'dados'))
    expect(info.legacyDir).toBeNull()
    expect(existsSync(join(info.dir, 'memories'))).toBe(true)
    expect(existsSync(join(root, '.agent-code', 'location.json'))).toBe(false)
    expect(existsSync(join(root, 'agent-code'))).toBe(false)
  })
})
