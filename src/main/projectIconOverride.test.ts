// @vitest-environment node
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { apagarLogoEscolhida, gravarLogoEscolhida, lerLogoEscolhida } from './projectIconOverride'

describe('logo escolhida do projeto', () => {
  it('grava, lê como data URL, troca e volta ao automático', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'logo-'))
    const dir = join(raiz, 'project-icons')
    const png = join(raiz, 'logo.png')
    const svg = join(raiz, 'logo.svg')
    writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    writeFileSync(svg, '<svg/>')
    expect(lerLogoEscolhida(dir, 'C:/proj/a')).toBeNull()
    gravarLogoEscolhida(dir, 'C:/proj/a', png)
    expect(lerLogoEscolhida(dir, 'C:/proj/a')).toBe('data:image/png;base64,iVBORw==')
    gravarLogoEscolhida(dir, 'C:/proj/a', svg) // troca: só a nova fica
    expect(lerLogoEscolhida(dir, 'C:/proj/a')).toMatch(/^data:image\/svg\+xml;base64,/)
    expect(lerLogoEscolhida(dir, 'C:/proj/b')).toBeNull() // outro projeto não é afetado
    apagarLogoEscolhida(dir, 'C:/proj/a')
    expect(lerLogoEscolhida(dir, 'C:/proj/a')).toBeNull()
  })

  it('recusa formato que não é imagem', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'logo-'))
    const txt = join(raiz, 'logo.txt')
    writeFileSync(txt, 'x')
    expect(() => gravarLogoEscolhida(join(raiz, 'd'), 'C:/p', txt)).toThrow(/Formato não aceito/)
  })
})
