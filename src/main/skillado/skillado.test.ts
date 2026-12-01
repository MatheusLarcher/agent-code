// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DiscoveredSkill } from '../skillDiscovery'
import { lerDecisao, promptSistema } from './roteador'
import { Skillado } from './skillado'
import { regraBate, regrasDoUsuario } from './indice'

let raiz = ''
afterEach(() => raiz && rmSync(raiz, { recursive: true, force: true }))

function skill(nome: string, descricao: string): DiscoveredSkill {
  const dir = join(raiz, nome)
  mkdirSync(dir, { recursive: true })
  const skillFile = join(dir, 'SKILL.md')
  writeFileSync(skillFile, `---\nname: ${nome}\ndescription: ${descricao}\n---\n\n# Manual de ${nome}\nPasso 1.`)
  return { name: nome, description: descricao, skillFile, root: raiz, source: 'user-claude', native: false, modifiedAtMs: 1, sizeBytes: 10 }
}

describe('Skillado', () => {
  it('indica, carrega a central uma vez só e respeita a que o agente já leu', async () => {
    raiz = mkdtempSync(join(tmpdir(), 'skillado-'))
    const skills = [skill('frontend-design', 'telas e layout'), skill('ux-writing', 'texto de botão')]
    const perguntar = vi.fn(async () => '{"indicar": ["frontend-design", "ux-writing", "inventada"], "carregar": "frontend-design", "motivo": "tela nova"}')
    const eventos: string[] = []
    const registro: Array<Record<string, unknown>> = []
    const s = new Skillado({ convId: 'c1', cwd: raiz, arquivosRegra: [], skills: () => skills, perguntar, aoEvento: (e) => eventos.push(e.estado), registrar: (l) => registro.push(l) })

    // Sem citar a skill nem regra do usuário: só indica; o "carregar" fica em observação.
    const r0 = await s.decidir('faz a tela de login', '')
    expect(r0.bloco).toContain('[SKILLADO] Skills para este pedido')
    expect(r0.bloco).not.toContain('# Manual de frontend-design')
    expect(registro.at(-1)).toMatchObject({ tipo: 'decidiu', carregar: 'frontend-design', carregou: false })
    eventos.length = 0

    // Citada no pedido: a trava deixa e o manual vai junto.
    const r1 = await s.decidir('usa o frontend-design na tela de login', '')
    expect(r1.decisao?.indicar).toEqual(['frontend-design', 'ux-writing'])
    expect(r1.bloco).toContain('[SKILLADO] Skills para este pedido: frontend-design, ux-writing — tela nova.')
    expect(r1.bloco).toContain('# Manual de frontend-design')
    expect(eventos).toEqual(['pensando', 'pronto'])

    const r2 = await s.decidir('ajusta o botão do frontend-design', 'faz a tela de login')
    expect(r2.bloco).toContain('[SKILLADO] Skills')
    expect(r2.bloco).not.toContain('# Manual de frontend-design')

    // O agente leu ux-writing sozinho: o Skillado não carrega de novo.
    s.notarFerramenta('Skill', { skill: 'ux-writing' })
    expect(registro.at(-1)).toMatchObject({ tipo: 'usou', skill: 'ux-writing' })
    perguntar.mockResolvedValueOnce('{"indicar": ["ux-writing"], "carregar": "ux-writing", "motivo": "texto"}')
    expect((await s.decidir('muda o texto com o ux-writing', '')).bloco).not.toContain('# Manual de ux-writing')
  })

  it('resposta inválida ou vazia não trava: sem bloco', async () => {
    raiz = mkdtempSync(join(tmpdir(), 'skillado-'))
    const skills = [skill('frontend-design', 'telas')]
    const s = new Skillado({ convId: 'c1', cwd: raiz, arquivosRegra: [], skills: () => skills, perguntar: async () => 'não sei' })
    expect(await s.decidir('oi', '')).toEqual({ bloco: '', decisao: null })
    const vazio = new Skillado({ convId: 'c1', cwd: raiz, arquivosRegra: [], skills: () => skills, perguntar: async () => '{"indicar": [], "carregar": null}' })
    expect((await vazio.decidir('ok valeu', '')).bloco).toBe('')
  })

  it('arquivos mexidos vão para a pergunta', async () => {
    raiz = mkdtempSync(join(tmpdir(), 'skillado-'))
    const perguntar = vi.fn(async (_sistema: string, _pedido: string) => '{"indicar": [], "carregar": null}')
    const s = new Skillado({ convId: 'c1', cwd: raiz, arquivosRegra: [], skills: () => [skill('react-patterns', 'react')], perguntar })
    s.notarFerramenta('Edit', { file_path: 'C:/p/src/components/Painel.tsx' })
    await s.decidir('pode seguir', 'mexendo no painel')
    expect(perguntar.mock.calls[0][1]).toContain('components/Painel.tsx')
  })
})

describe('roteador e regras', () => {
  it('lê as regras "assunto → `skill`" do CLAUDE.md, várias por linha', () => {
    const r = regrasDoUsuario(['- Componente, hook ou página React → `react-patterns`; testes de React → `react-testing`'])
    expect(r.get('react-patterns')).toEqual(['Componente, hook ou página React'])
    expect(r.get('react-testing')).toEqual(['testes de React'])
    expect(regraBate('testes de React', 'escreve os testes do componente react')).toBe(true)
  })

  it('o prompt de sistema leva o catálogo e as regras; a decisão descarta nome fora do catálogo', () => {
    const sistema = promptSistema([{ nome: 'react-patterns', descricao: 'React', quando: [], regras: ['Componente React'], arquivo: '' }])
    expect(sistema).toContain('- react-patterns: React')
    expect(sistema).toContain('- Componente React → react-patterns')
    expect(lerDecisao('{"indicar": ["x"], "carregar": "x"}', new Set(['react-patterns']))).toEqual({ indicar: [], carregar: null, motivo: '' })
  })
})

describe('Skillado — regra do usuário libera o carregar', () => {
  it('"Tela, página… → frontend-design" + pedido sobre tela: carrega; conversa sozinha não libera', async () => {
    raiz = mkdtempSync(join(tmpdir(), 'skillado-'))
    const regrasArq = join(raiz, 'CLAUDE.md')
    writeFileSync(regrasArq, '- Tela, página, componente, layout ou CSS → `frontend-design`')
    const skills = [skill('frontend-design', 'telas')]
    const perguntar = async () => '{"indicar": ["frontend-design"], "carregar": "frontend-design", "motivo": "tela"}'
    const s = new Skillado({ convId: 'c1', cwd: raiz, arquivosRegra: [regrasArq], skills: () => skills, perguntar })
    expect((await s.decidir('pode seguir', 'refaz a tela de login')).bloco).not.toContain('# Manual de frontend-design')
    expect((await s.decidir('refaz a tela de login', '')).bloco).toContain('# Manual de frontend-design')
  })
})

describe('Skillado — decisão atrasada', () => {
  it('sem o manual: vira ordem de ler pela ferramenta Skill e deixa de contar como carregada', async () => {
    raiz = mkdtempSync(join(tmpdir(), 'skillado-'))
    const skills = [skill('frontend-design', 'telas')]
    const eventos: boolean[] = []
    const s = new Skillado({
      convId: 'c1', cwd: raiz, arquivosRegra: [], skills: () => skills,
      perguntar: async () => '{"indicar": ["frontend-design"], "carregar": "frontend-design", "motivo": "tela"}',
      aoEvento: (e) => e.estado === 'pronto' && eventos.push(e.carregou)
    })
    const r = await s.decidir('usa o frontend-design', '')
    const texto = s.atrasada(r.decisao!, r.bloco)
    expect(texto).not.toContain('# Manual de frontend-design')
    expect(texto).toContain('Leia AGORA a skill "frontend-design"')
    expect(eventos).toEqual([true, false])
    // Não contou como carregada: na próxima mensagem pode ir inteira.
    expect((await s.decidir('usa o frontend-design de novo', '')).bloco).toContain('# Manual de frontend-design')
  })
})
