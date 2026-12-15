// @vitest-environment node
// Regra de certeza do tema (D63): troca só quando sentido (corte relativo) e palavras concordam.
import { describe, expect, it } from 'vitest'
import { catalogoAtualizado, decidirTemas, lerCatalogoTemas, REGRA_GRAVAR_TEMAS, temaPeloCatalogo } from './bibliotecarioTemas'
import type { FichaMemoria } from './fichas'
import { montarSentido } from './sentido'

const ficha = (id: string, tema: string, texto: string): FichaMemoria => ({
  id, tema, temaDeclarado: false, nivel: 'medio', titulo: texto, gancho: texto, texto, criadaEm: null, modificadaEm: null, ultimoUsoEm: null,
  sempre: false, importancia: 3, gatilhos: [], termos: [], contradiz: [], relacionadas: [], substitui: []
})
// Eixos: 0 padaria · 1 oficina · 2 escola · 3 banda · 4 viagem · 5 comum a todos.
const v = (...x: number[]): number[] => x
const fichas = [
  ficha('padaria/a.md', 'padaria', 'pão francês da padaria custa 90 centavos'),
  ficha('padaria/b.md', 'padaria', 'padaria abre às 6h'),
  ficha('oficina/a.md', 'oficina', 'oficina troca óleo do carro'),
  ficha('oficina/b.md', 'oficina', 'oficina do zé alinha pneus'),
  ficha('escola/a.md', 'escola', 'reunião de pais na escola'),
  ficha('escola/b.md', 'escola', 'escola volta às aulas em fevereiro'),
  ficha('banda/a.md', 'banda', 'ensaio da banda na quinta'),
  ficha('banda/b.md', 'banda', 'banda toca no bar sábado'),
  ficha('viagem/a.md', 'viagem', 'passagem da viagem para Recife'),
  ficha('viagem/b.md', 'viagem', 'hotel da viagem reservado'),
  ficha('solta-padaria.md', 'geral', 'cores do site da padaria'),
  ficha('solta-vaga.md', 'geral', 'rascunho: algo com Pedro, não decidido')
]
const vetores = new Map<string, number[]>([
  ['padaria/a.md', v(1, 0, 0, 0, 0, 0.1)], ['padaria/b.md', v(0.9, 0.1, 0, 0, 0, 0.1)],
  ['oficina/a.md', v(0, 1, 0, 0, 0, 0.1)], ['oficina/b.md', v(0.1, 0.9, 0, 0, 0, 0.1)],
  ['escola/a.md', v(0, 0, 1, 0, 0, 0.1)], ['escola/b.md', v(0, 0.1, 0.9, 0, 0, 0.1)],
  ['banda/a.md', v(0, 0, 0, 1, 0, 0.1)], ['banda/b.md', v(0, 0, 0, 0.9, 0.1, 0.1)],
  ['viagem/a.md', v(0, 0, 0, 0, 1, 0.1)], ['viagem/b.md', v(0, 0, 0, 0.1, 0.9, 0.1)],
  ['solta-padaria.md', v(0.95, 0.05, 0, 0, 0, 0.1)], ['solta-vaga.md', v(0.3, 0.3, 0.3, 0.3, 0.3, 1)]
])
const sentido = montarSentido(fichas, vetores, async () => [])

describe('decidirTemas com a regra de certeza', () => {
  it('memória clara vai para o tema; vaga fica onde está', () => {
    const r = new Map(decidirTemas(fichas, sentido, REGRA_GRAVAR_TEMAS).map((s) => [s.id, s.para]))
    expect(r.get('solta-padaria.md')).toBe('padaria')
    expect(r.get('solta-vaga.md')).toBeNull()
  })
  it('sem palavras em comum com o tema, não troca mesmo com sentido forte', () => {
    const semPalavra = fichas.map((f) => (f.id === 'solta-padaria.md' ? { ...f, titulo: 'paleta marrom', gancho: 'paleta marrom', texto: 'paleta marrom e creme' } : f))
    const r = decidirTemas(semPalavra, montarSentido(semPalavra, vetores, async () => []), REGRA_GRAVAR_TEMAS)
    expect(r.find((s) => s.id === 'solta-padaria.md')?.para).toBeNull()
  })
})

describe('catálogo de temas do usuário (D64)', () => {
  const catalogo = lerCatalogoTemas('# Temas\n- aproxima: morador, encomenda, DRE, associação\n- itp: ERP ITP, matrícula\nlinha solta')
  it('lê o formato `- tema: palavras` e ignora o resto', () => {
    expect([...catalogo.keys()]).toEqual(['aproxima', 'itp'])
    expect(catalogo.get('aproxima')).toContain('associacao')
  })
  it('decide só com um tema e palavra inteira', () => {
    expect(temaPeloCatalogo(ficha('x.md', 'geral', 'portaria registra a encomenda do morador'), catalogo)).toBe('aproxima')
    expect(temaPeloCatalogo(ficha('x.md', 'geral', 'matrícula do morador'), catalogo)).toBeNull()
    expect(temaPeloCatalogo(ficha('x.md', 'geral', 'moradores'), catalogo)).toBeNull()
  })
  it('memória sem tema numa pasta de outro assunto vai para o tema do catálogo (2 palavras)', () => {
    const fs = [...fichas, ficha('oficina/c.md', 'oficina', 'encomenda do morador chega na portaria')]
    const r = decidirTemas(fs, montarSentido(fs, new Map([...vetores, ['oficina/c.md', v(0, 1, 0, 0, 0, 0.1)]]), async () => []), {
      ...REGRA_GRAVAR_TEMAS, palavrasPorTema: catalogo
    })
    expect(r.find((s) => s.id === 'oficina/c.md')?.para).toBe('aproxima')
  })
  it('com 3 temas o z contra os outros ainda troca', () => {
    const tres = fichas.filter((f) => !/^(banda|viagem)\//.test(f.id))
    const r = decidirTemas(tres, montarSentido(tres, vetores, async () => []), REGRA_GRAVAR_TEMAS)
    expect(r.find((s) => s.id === 'solta-padaria.md')?.para).toBe('padaria')
  })
})

describe('catálogo de temas não se repete', () => {
  const comTermos = (id: string, tema: string, termos: string[]): FichaMemoria => ({ ...ficha(id, tema, id), termos })
  const acervo = [comTermos('ui/a.md', 'ui', ['ui']), comTermos('ui/b.md', 'ui', ['ui']), comTermos('opti/a.md', 'opti', ['deploy', 'vps']), comTermos('opti/b.md', 'opti', ['deploy', 'vps'])]

  it('tema já escrito só com palavra curta (- ui: ui) não é reescrito a cada passada', () => {
    const atual = '# Catálogo\n\n- ui: ui\n- opti: opti, deploy, vps\n'
    expect(lerCatalogoTemas(atual).has('ui')).toBe(true)
    expect(catalogoAtualizado(atual, acervo, new Set())).toBeNull()
  })

  it('tema cuja única palavra é o próprio nome não entra', () => {
    const novo = catalogoAtualizado(null, acervo, new Set())!
    expect(novo).toContain('- opti: opti, deploy, vps')
    expect(novo).not.toContain('- ui:')
  })

  it('linhas repetidas das versões antigas saem, a primeira fica', () => {
    const atual = '# Catálogo\n\n- ui: ui\n- ui: ui\n- opti: opti, deploy, vps\n- ui: ui\n'
    expect(catalogoAtualizado(atual, acervo, new Set())).toBe('# Catálogo\n\n- ui: ui\n- opti: opti, deploy, vps\n')
  })
})
