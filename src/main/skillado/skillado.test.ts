// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DiscoveredSkill } from '../skillDiscovery'
import { lerDecisao, promptSistema } from './roteador'
import { lembrarTopo, Skillado, zerarTopos } from './skillado'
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

    // Citada no pedido: a conta decide sem o modelo (02/12) e o manual vai junto.
    const chamadas = perguntar.mock.calls.length
    const r1 = await s.decidir('usa o frontend-design na tela de login', '')
    expect(perguntar.mock.calls.length).toBe(chamadas)
    expect(r1.decisao?.indicar).toEqual(['frontend-design'])
    expect(r1.bloco).toContain('[SKILLADO] Skills para este pedido: frontend-design — você citou a skill no pedido.')
    expect(r1.bloco).toContain('# Manual de frontend-design')
    expect(eventos).toEqual(['pensando', 'pensando', 'pronto'])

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

describe('Skillado — cascata (conta antes do modelo)', () => {
  it('pedido menos parecido que a mediana dos recentes: nenhuma skill, sem chamar o modelo', async () => {
    zerarTopos()
    for (let i = 0; i < 20; i++) lembrarTopo(0.9)
    raiz = mkdtempSync(join(tmpdir(), 'skillado-'))
    const perguntar = vi.fn(async () => '{"indicar": ["frontend-design"], "carregar": null, "motivo": "tela"}')
    const s = new Skillado({
      convId: 'c-calado', cwd: raiz, arquivosRegra: [], skills: () => [skill('frontend-design', 'telas')], perguntar,
      historico: { consultar: async () => ({ vizinhas: [], topo: 0.5 }), acrescentar: async () => undefined }
    })
    const r = await s.decidir('oi, tudo bem?', '')
    expect(perguntar).not.toHaveBeenCalled()
    expect(r.decisao?.indicar).toEqual([])
    // Acima da mediana: vai ao modelo.
    const s2 = new Skillado({
      convId: 'c-meio', cwd: raiz, arquivosRegra: [], skills: () => [skill('frontend-design', 'telas')], perguntar,
      historico: { consultar: async () => ({ vizinhas: [], topo: 0.95 }), acrescentar: async () => undefined }
    })
    await s2.decidir('melhora o layout', '')
    expect(perguntar).toHaveBeenCalledTimes(1)
    zerarTopos()
  })
})

describe('Skillado — histórico, ligar e passos', () => {
  it('a dica do histórico vai para o modelo e vira o 1º passo', async () => {
    raiz = mkdtempSync(join(tmpdir(), 'skillado-'))
    const perguntar = vi.fn(async (_s: string, _p: string) => '{"indicar": ["frontend-design"], "carregar": null, "motivo": "tela"}')
    const eventos: Array<{ passos: Array<{ etapa: string }> }> = []
    const s = new Skillado({
      convId: 'c1', cwd: raiz, arquivosRegra: [], skills: () => [skill('frontend-design', 'telas')], perguntar,
      historico: { consultar: async () => ({ vizinhas: [{ skill: 'frontend-design', votos: 1.6, vezes: 2 }, { skill: 'fora-do-catalogo', votos: 1, vezes: 1 }], topo: 0.9 }), acrescentar: async () => undefined },
      aoEvento: (e) => eventos.push(e)
    })
    await s.decidir('melhora o layout', '')
    expect(perguntar.mock.calls[0][1]).toContain('PEDIDOS PARECIDOS DO USUÁRIO USARAM')
    expect(perguntar.mock.calls[0][1]).toContain('frontend-design (2×)')
    expect(perguntar.mock.calls[0][1]).not.toContain('fora-do-catalogo')
    expect(eventos.at(-1)!.passos.map((p) => p.etapa)).toEqual(['historico', 'modelo', 'resultado'])
  })

  it('ligar uma recomendada: vai inteira na próxima mensagem, mesmo sem o modelo carregar', async () => {
    raiz = mkdtempSync(join(tmpdir(), 'skillado-'))
    const s = new Skillado({
      convId: 'c-ligar', cwd: raiz, arquivosRegra: [], skills: () => [skill('ux-writing', 'textos')],
      perguntar: async () => '{"indicar": ["ux-writing"], "carregar": null, "motivo": "texto"}'
    })
    expect((await s.decidir('muda o texto do botão', '')).bloco).not.toContain('# Manual de ux-writing')
    expect(s.fixar('nao-existe')).toBe(false)
    expect(s.fixar('ux-writing')).toBe(true)
    // Vai na hora, junto da mensagem que sai — sem esperar a decisão do modelo.
    const ligadas = s.consumirFixadas()
    expect(ligadas).toContain('[SKILLADO: "ux-writing" carregada (ligada pelo usuário)')
    expect(ligadas).toContain('# Manual de ux-writing')
    // Uma vez só, e a decisão seguinte já a vê "na conversa".
    expect(s.consumirFixadas()).toBe('')
    expect((await s.decidir('mais um', '')).bloco).not.toContain('# Manual de ux-writing')
    expect(s.ultimo()?.naConversa).toContain('ux-writing')
    s.encerrar()
  })
})

describe('histórico de skills', () => {
  it('lê os pedidos com skill de uma conversa do Claude Code e vota pelos vizinhos', async () => {
    const { exemplosDoTexto, HistoricoSkills } = await import('./historico')
    const linhas = [
      { type: 'user', message: { content: 'refaz a tela de login' } },
      { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'plug:frontend-design' } }] } },
      { type: 'user', message: { content: 'ok valeu' } },
      { type: 'assistant', message: { content: [{ type: 'text', text: 'de nada' }] } }
    ].map((l) => JSON.stringify(l)).join('\n')
    const ex = exemplosDoTexto(linhas, 'a.jsonl')
    expect(ex).toEqual([{ pedido: 'refaz a tela de login', skills: ['frontend-design'], fonte: 'a.jsonl' }])
    // vetores de mentira: "tela" ≈ [1,0], resto ≈ [0,1]
    const embed = async (ts: string[]) => ts.map((t) => (t.includes('tela') ? [1, 0] : [0, 1]))
    const h = new HistoricoSkills(embed, async () => [...ex, { pedido: 'cria a migration', skills: ['typeorm-migration'], fonte: 'b' }])
    await h.preparar()
    expect((await h.dicas('outra tela de cadastro'))[0]).toMatchObject({ skill: 'frontend-design', vezes: 1 })
  })
})

describe('citação da skill no pedido', () => {
  it('nome inteiro, com espaço ou encurtado (6+ letras) vale; parte solta não', async () => {
    const { citada } = await import('./skillado')
    expect(citada('brainstorming', 'Perfeito, chame a skill brainstorm')).toBe(true)
    expect(citada('frontend-design', 'usa o frontend design aqui')).toBe(true)
    expect(citada('ux-writing', 'passa o /ux-writing')).toBe(true)
    expect(citada('frontend-design', 'mexe no frontend')).toBe(false)
    expect(citada('writing-plans', 'chame a skill de planejamento')).toBe(false)
    // nome de uma palavra: menção casual não vale; marca explícita vale
    expect(citada('relatorios', 'os relatórios dos agentes mostram o consumo')).toBe(false)
    expect(citada('relatorios', 'use a skill relatorios')).toBe(true)
    expect(citada('relatorios', 'roda o /relatorios')).toBe(true)
    expect(citada('security', 'faz a revisão de `security` aqui')).toBe(true)
  })
})

describe('Skillado — ligar skill que o agente já abriu', () => {
  it('não manda de novo e o painel fica sabendo na hora em que o agente abre', async () => {
    raiz = mkdtempSync(join(tmpdir(), 'skillado-'))
    const eventos: Array<{ naConversa: string[]; fixadas: string[] }> = []
    const s = new Skillado({
      convId: 'c-ja', cwd: raiz, arquivosRegra: [], skills: () => [skill('production-audit', 'auditoria'), skill('security', 'segurança')],
      perguntar: async () => '{"indicar": ["production-audit", "security"], "carregar": null, "motivo": "auditoria"}',
      aoEvento: (e) => eventos.push(e)
    })
    await s.decidir('faz uma auditoria', '')
    s.notarFerramenta('Skill', { skill: 'production-audit' })
    expect(eventos.at(-1)!.naConversa).toEqual(['production-audit'])
    expect(s.fixar('production-audit')).toBe(true)
    expect(eventos.at(-1)!.fixadas).toEqual([])
    expect(s.consumirFixadas()).toBe('')
    // A outra continua podendo ser ligada, sozinha.
    s.fixar('security')
    expect(eventos.at(-1)!.fixadas).toEqual(['security'])
    s.encerrar()
  })
})

