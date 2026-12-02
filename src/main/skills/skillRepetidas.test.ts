import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { aplicarJuncao, contarUsos, gruposDaResposta, limparJuncao, pastaDaSkill, perguntaJuntar, skillsDoUsuario } from './skillRepetidas'

function skill(root: string, name: string, corpo = 'corpo', extras: Record<string, string> = {}): void {
  mkdirSync(join(root, name), { recursive: true })
  writeFileSync(join(root, name, 'SKILL.md'), `---\nname: ${name}\ndescription: faz ${name}\n---\n${corpo}\n`, 'utf8')
  for (const [f, t] of Object.entries(extras)) {
    mkdirSync(join(root, name, f, '..'), { recursive: true })
    writeFileSync(join(root, name, f), t, 'utf8')
  }
}

const skills = [
  { name: 'code-review', description: 'revisa', dir: '' },
  { name: 'adversarial-review', description: 'revisa duro', dir: '' },
  { name: 'requesting-code-review', description: 'pede revisão', dir: '' },
  { name: 'caveman', description: 'fala curto', dir: '' }
]

describe('skills repetidas', () => {
  it('lê só as pastas com SKILL.md e conta os usos do histórico', () => {
    const root = mkdtempSync(join(tmpdir(), 'rep-'))
    skill(root, 'a')
    mkdirSync(join(root, 'sem-skill'))
    expect(skillsDoUsuario(root).map((s) => s.name)).toEqual(['a'])
    const usos = contarUsos([
      { pedido: 'x', skills: ['a', 'b'], fonte: '1' },
      { pedido: 'y', skills: ['a'], fonte: '2' }
    ])
    expect(usos.get('a')).toBe(2)
    expect(usos.get('b')).toBe(1)
  })

  it('aceita só skills que existem, uma vez cada, e recomenda a mais usada', () => {
    const raw = 'Aqui:\n{"grupos":[{"tipo":"Revisão de código","skills":["code-review","adversarial-review","inventada","requesting-code-review"],"motivo":"todas revisam"},{"tipo":"x","skills":["code-review","caveman"]},{"tipo":"y","skills":["caveman"]}]}'
    const usos = new Map([['adversarial-review', 9], ['code-review', 2]])
    const grupos = gruposDaResposta(raw, skills, usos)!
    expect(grupos).toHaveLength(1)
    expect(grupos[0].skills.map((s) => s.name)).toEqual(['code-review', 'adversarial-review', 'requesting-code-review'])
    expect(grupos[0].recomendada).toBe('adversarial-review')
    expect(gruposDaResposta('sem json', skills, usos)).toBeNull()
    expect(gruposDaResposta('{"grupos":[]}', skills, usos)).toEqual([])
  })

  it('confere a junção: cerca de código sai, nome tem que ser o escolhido', () => {
    const ok = '```markdown\n---\nname: a\ndescription: junta tudo\n---\ncorpo\n```'
    expect(limparJuncao(ok, 'a')).toBe('---\nname: a\ndescription: junta tudo\n---\ncorpo\n')
    expect(limparJuncao(ok, 'b')).toBeNull()
    expect(limparJuncao('sem cabeçalho', 'a')).toBeNull()
    expect(perguntaJuntar('a', [{ name: 'a', texto: 'A' }, { name: 'b', texto: 'B' }])).toContain('SKILL: a (principal)')
  })

  it('não sai da pasta de skills', () => {
    const root = mkdtempSync(join(tmpdir(), 'rep-'))
    skill(root, 'a')
    expect(pastaDaSkill(root, 'a')).toBeTruthy()
    expect(pastaDaSkill(root, '..')).toBeNull()
    expect(pastaDaSkill(root, 'nao-existe')).toBeNull()
  })

  it('grava a juntada com os arquivos dela e os extras das outras, e guarda as antigas no backup', () => {
    const base = mkdtempSync(join(tmpdir(), 'rep-'))
    const root = join(base, 'skills')
    const app = join(base, 'app')
    skill(root, 'a', 'A', { 'ref/guia.md': 'guia de a' })
    skill(root, 'b', 'B', { 'scripts/run.sh': 'echo b' })
    const texto = '---\nname: a\ndescription: a e b juntas\n---\ntudo'
    const backup = aplicarJuncao(root, app, ['a', 'b'], 'a', texto, new Date(2026, 11, 2))
    expect(backup).toBe(join(app, 'skills-removidas-2026-12-02'))
    expect(readFileSync(join(root, 'a', 'SKILL.md'), 'utf8')).toBe(`${texto}\n`)
    expect(readFileSync(join(root, 'a', 'ref', 'guia.md'), 'utf8')).toBe('guia de a')
    expect(readFileSync(join(root, 'a', 'mesclada-de', 'b', 'scripts', 'run.sh'), 'utf8')).toBe('echo b')
    expect(existsSync(join(root, 'b'))).toBe(false)
    expect(readFileSync(join(backup, 'a', 'SKILL.md'), 'utf8')).toContain('A')
    expect(readFileSync(join(backup, 'b', 'SKILL.md'), 'utf8')).toContain('B')
  })

  it('recusa texto inválido sem mexer em nada', () => {
    const base = mkdtempSync(join(tmpdir(), 'rep-'))
    const root = join(base, 'skills')
    skill(root, 'a')
    skill(root, 'b')
    expect(() => aplicarJuncao(root, join(base, 'app'), ['a', 'b'], 'a', 'lixo')).toThrow()
    expect(() => aplicarJuncao(root, join(base, 'app'), ['a', 'b'], 'c', '---\nname: c\ndescription: x\n---\n')).toThrow()
    expect(existsSync(join(root, 'b', 'SKILL.md'))).toBe(true)
    expect(existsSync(join(base, 'app'))).toBe(false)
  })
})
