// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TRANSITION_MARKER, resolveDataDir } from './dataTransition'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function scenario(): { root: string; legacy: string; fixed: string } {
  const root = mkdtempSync(join(tmpdir(), 'agent-transicao-'))
  roots.push(root)
  return { root, legacy: join(root, 'OneDrive', 'agent-code'), fixed: join(root, 'local', 'dados') }
}

/** Uma pasta "Salvar dados" no formato antigo, com índice de memórias, cofre, plano e skill. */
function fillLegacy(legacy: string): void {
  mkdirSync(join(legacy, 'memories', '2D'), { recursive: true })
  mkdirSync(join(legacy, 'skills', 'minha-skill'), { recursive: true })
  mkdirSync(join(legacy, 'vault'), { recursive: true })
  mkdirSync(join(legacy, 'planning', 'agent-code', 'plano-1', 'midia'), { recursive: true })
  mkdirSync(join(legacy, 'backups'), { recursive: true })
  mkdirSync(join(legacy, 'native'), { recursive: true })
  writeFileSync(join(legacy, 'memories', 'MEMORY.md'), '# índice\n- [a](a.md)\n')
  writeFileSync(join(legacy, 'memories', '.memory-projection.json'), '{"revision":7}')
  writeFileSync(join(legacy, 'memories', 'a.md'), 'memória a')
  writeFileSync(join(legacy, 'memories', '2D', 'b.md'), 'memória b')
  writeFileSync(join(legacy, 'skills', 'minha-skill', 'SKILL.md'), '# skill')
  writeFileSync(join(legacy, 'skills', '.agent-code-bundled.json'), '{"version":1,"skills":[]}')
  writeFileSync(join(legacy, 'vault', 'secret-vault.json'), '{"key":"x","secrets":{}}')
  writeFileSync(join(legacy, 'vault', '.secret-vault-abc.tmp'), 'lixo')
  writeFileSync(join(legacy, 'planning', 'agent-code', 'plano-1', '_roteiro.md'), '# plano')
  writeFileSync(join(legacy, 'planning', 'agent-code', 'plano-1', 'midia', 'grande.bin'), Buffer.alloc(3 * 1024 * 1024 + 17, 7))
  writeFileSync(join(legacy, 'backups', 'antigo.dump'), 'dump')
}

function tree(dir: string, rel = ''): string[] {
  return readdirSync(join(dir, rel), { withFileTypes: true }).flatMap((entry) => {
    const path = rel ? `${rel}/${entry.name}` : entry.name
    return entry.isDirectory() ? tree(dir, path) : [path]
  })
}

describe('transição da pasta de dados para a pasta local fixa', () => {
  it('copia memórias, skills, cofre e planos, com o índice junto, e não mexe na origem', () => {
    const { legacy, fixed } = scenario()
    fillLegacy(legacy)
    const before = tree(legacy).sort()
    const logs: string[] = []

    const result = resolveDataDir({ fixedDir: fixed, legacyDir: legacy, log: (line) => logs.push(line) })

    expect(result).toMatchObject({ dir: fixed, status: 'copiada', from: legacy, files: 9 })
    expect(readFileSync(join(fixed, 'memories', 'MEMORY.md'), 'utf8')).toBe('# índice\n- [a](a.md)\n')
    expect(readFileSync(join(fixed, 'memories', '.memory-projection.json'), 'utf8')).toBe('{"revision":7}')
    expect(readFileSync(join(fixed, 'memories', '2D', 'b.md'), 'utf8')).toBe('memória b')
    expect(existsSync(join(fixed, 'skills', 'minha-skill', 'SKILL.md'))).toBe(true)
    expect(existsSync(join(fixed, 'vault', 'secret-vault.json'))).toBe(true)
    expect(readFileSync(join(fixed, 'planning', 'agent-code', 'plano-1', 'midia', 'grande.bin')).length).toBe(3 * 1024 * 1024 + 17)
    // Dumps antigos e o atalho das skills ficam onde estão; temporário do cofre não vai.
    expect(existsSync(join(fixed, 'backups'))).toBe(false)
    expect(existsSync(join(fixed, 'native'))).toBe(false)
    expect(existsSync(join(fixed, 'vault', '.secret-vault-abc.tmp'))).toBe(false)
    // A origem ficou exatamente como estava.
    expect(tree(legacy).sort()).toEqual(before)
    expect(JSON.parse(readFileSync(join(fixed, TRANSITION_MARKER), 'utf8'))).toMatchObject({ version: 1, from: legacy, files: 9 })
    expect(logs.join('\n')).toContain('a pasta antiga ficou como estava')
  })

  it('na abertura seguinte não copia de novo, mesmo que a pasta antiga tenha mudado', () => {
    const { legacy, fixed } = scenario()
    fillLegacy(legacy)
    resolveDataDir({ fixedDir: fixed, legacyDir: legacy })
    writeFileSync(join(fixed, 'memories', 'nova.md'), 'gravada depois, na pasta local')
    writeFileSync(join(legacy, 'memories', 'a.md'), 'o outro PC mexeu')

    const again = resolveDataDir({ fixedDir: fixed, legacyDir: legacy })

    expect(again).toMatchObject({ dir: fixed, status: 'ja-feita', from: legacy })
    expect(readFileSync(join(fixed, 'memories', 'a.md'), 'utf8')).toBe('memória a')
    expect(existsSync(join(fixed, 'memories', 'nova.md'))).toBe(true)
  })

  it('instalação nova usa a pasta local direto, sem pasta antiga', () => {
    const { fixed, legacy } = scenario()
    expect(resolveDataDir({ fixedDir: fixed, legacyDir: null })).toMatchObject({ dir: fixed, status: 'nova', from: null })
    expect(existsSync(join(fixed, TRANSITION_MARKER))).toBe(true)

    const other = scenario()
    mkdirSync(join(other.legacy, 'memories'), { recursive: true })
    expect(resolveDataDir({ fixedDir: other.fixed, legacyDir: other.legacy })).toMatchObject({ status: 'nova', from: null })
    expect(existsSync(legacy)).toBe(false)
  })

  it('pasta antiga só com backups do banco: nada a copiar, mas lembra de onde eles vêm', () => {
    const { fixed, legacy } = scenario()
    mkdirSync(join(legacy, 'backups'), { recursive: true })
    writeFileSync(join(legacy, 'backups', 'antigo.dump'), 'dump')
    expect(resolveDataDir({ fixedDir: fixed, legacyDir: legacy })).toMatchObject({ status: 'nova', from: legacy })
  })

  it('falha no meio da cópia: continua na pasta antiga, sem pasta local pela metade', () => {
    const { legacy, fixed } = scenario()
    fillLegacy(legacy)
    let copied = 0

    const result = resolveDataDir({
      fixedDir: fixed,
      legacyDir: legacy,
      copyFile: (source, target) => {
        if (++copied === 4) throw new Error('disco cheio')
        copyFileSync(source, target)
      }
    })

    expect(result).toMatchObject({ dir: legacy, status: 'falhou', from: legacy })
    expect(result.error).toContain('disco cheio')
    expect(existsSync(fixed)).toBe(false)
    expect(existsSync(`${fixed}.copiando`)).toBe(false)
    expect(readFileSync(join(legacy, 'memories', 'a.md'), 'utf8')).toBe('memória a')
    // Na abertura seguinte, com o disco bom, a cópia acontece.
    expect(resolveDataDir({ fixedDir: fixed, legacyDir: legacy }).status).toBe('copiada')
  })

  it('arquivo que chega diferente derruba a cópia inteira', () => {
    const { legacy, fixed } = scenario()
    fillLegacy(legacy)
    const result = resolveDataDir({
      fixedDir: fixed,
      legacyDir: legacy,
      copyFile: (source, target) => (source.endsWith('a.md') ? writeFileSync(target, 'memória X') : copyFileSync(source, target))
    })
    expect(result.status).toBe('falhou')
    expect(result.error).toContain('memories/a.md')
    expect(existsSync(fixed)).toBe(false)
  })

  it('não sobrescreve uma pasta local que já tem arquivos e não tem o marcador', () => {
    const { legacy, fixed } = scenario()
    fillLegacy(legacy)
    mkdirSync(join(fixed, 'memories'), { recursive: true })
    writeFileSync(join(fixed, 'memories', 'meu.md'), 'não apague')
    const result = resolveDataDir({ fixedDir: fixed, legacyDir: legacy })
    expect(result.status).toBe('falhou')
    expect(readFileSync(join(fixed, 'memories', 'meu.md'), 'utf8')).toBe('não apague')
  })

  it('atalho dentro da pasta antiga não é seguido nem copiado', () => {
    const { root, legacy, fixed } = scenario()
    fillLegacy(legacy)
    mkdirSync(join(root, 'fora'))
    writeFileSync(join(root, 'fora', 'segredo.txt'), 'fora da pasta')
    symlinkSync(join(root, 'fora'), join(legacy, 'skills', 'atalho'))
    const logs: string[] = []
    const result = resolveDataDir({ fixedDir: fixed, legacyDir: legacy, log: (line) => logs.push(line) })
    expect(result.status).toBe('copiada')
    expect(existsSync(join(fixed, 'skills', 'atalho'))).toBe(false)
    expect(logs.join('\n')).toContain('skills/atalho')
  })
})
