import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contarMemorias, motivoPastaInvalida, pastaDasMemorias, procurarPastasDeMemorias } from './pastaMemorias'

function pastaCom(dir: string, n: number): string {
  mkdirSync(join(dir, 'tema'), { recursive: true })
  writeFileSync(join(dir, 'MEMORY.md'), '- índice')
  for (let i = 0; i < n; i++) writeFileSync(join(dir, i % 2 ? 'tema' : '', `m${i}.md`), 'x')
  return dir
}

describe('pasta das memórias escolhida', () => {
  const raiz = mkdtempSync(join(tmpdir(), 'pasta-mem-'))

  it('guarda em <escolhida>/memories, ou na própria se ela já se chama memories ou tem MEMORY.md', () => {
    expect(pastaDasMemorias(join(raiz, 'agent-code'))).toBe(join(raiz, 'agent-code', 'memories'))
    expect(pastaDasMemorias(join(raiz, 'Memories'))).toBe(join(raiz, 'Memories'))
    const comIndice = pastaCom(join(raiz, 'minhas-memorias'), 1)
    expect(pastaDasMemorias(comIndice)).toBe(comIndice)
  })

  it('recusa caminho relativo, disco inteiro, arquivo e pasta inexistente', () => {
    expect(motivoPastaInvalida(raiz)).toBeNull()
    expect(motivoPastaInvalida('relativa/pasta')).not.toBeNull()
    expect(motivoPastaInvalida(parse(raiz).root)).not.toBeNull()
    const arquivo = join(raiz, 'a.txt')
    writeFileSync(arquivo, 'x')
    expect(motivoPastaInvalida(arquivo)).not.toBeNull()
    expect(motivoPastaInvalida(join(raiz, 'nao-existe'))).not.toBeNull()
    expect(motivoPastaInvalida(42)).not.toBeNull()
  })
})

describe('procurar pastas de memórias no computador', () => {
  it('acha as pastas com MEMORY.md, mais memórias primeiro, sem a atual, ocultas ou com poucas', async () => {
    const casa = mkdtempSync(join(tmpdir(), 'casa-'))
    const atual = pastaCom(join(casa, 'atual', 'memories'), 9)
    const docs = pastaCom(join(casa, 'Documents', 'agent-code', 'memories'), 6)
    const outra = pastaCom(join(casa, 'OneDrive', 'mem'), 4)
    pastaCom(join(casa, '.claude', 'memory'), 20)
    pastaCom(join(casa, 'node_modules', 'x'), 20)
    pastaCom(join(casa, 'quase-vazia'), 2)
    expect(await contarMemorias(docs)).toBe(6)
    const achadas = await procurarPastasDeMemorias([casa], atual)
    expect(achadas).toEqual([
      { pasta: docs, memorias: 6 },
      { pasta: outra, memorias: 4 }
    ])
    // Outro app com mais memórias não passa na frente do lugar antigo do Agent Code.
    const outroApp = pastaCom(join(casa, 'Documents', '2dev', 'memories'), 12)
    const [primeira, segunda] = await procurarPastasDeMemorias([casa], atual, [docs])
    expect(primeira).toEqual({ pasta: docs, memorias: 6, conhecida: true })
    expect(segunda.pasta).toBe(outroApp)
  })
})
