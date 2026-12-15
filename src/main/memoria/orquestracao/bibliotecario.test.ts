// @vitest-environment node
// Bibliotecário (spec §7, checklist E2/E4/E5/E7/E10/E11) sobre um acervo de mentira montado
// numa pasta temporária. Sentido de mentira e determinístico (palavras em comum).
import { afterAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { comCampos, lerCampos } from '../cabecalho'
import type { MemoryProposeInput } from '../../memory/memoryModel'
import { normalizarTermo } from './catalogo'
import { aplicarPassada, datasConfiaveis, lerLayoutIA, PASTAS_GENERICAS, planejarPassada, temasQueParecemOMesmo, textoPreservado, type EntradaBibliotecario, type OpcoesPassada, relatorioMarkdown, pareceRepetida } from './bibliotecario'
import { BIBLIOTECARIO_PADRAO } from '../../../shared/ipc'
import { AgendaBibliotecario, mensagemDaPassada } from './bibliotecarioAgenda'
import { entradasParaThread, planejarComPreparo } from './bibliotecarioPlano'
import { prepararBusca } from './preparar'

const HOJE = Date.parse('2026-11-27T12:00:00Z')
const DIM = 256
async function embedFalso(textos: string[]): Promise<number[][]> {
  return textos.map((t) => {
    const v = new Array<number>(DIM).fill(0)
    for (const w of normalizarTermo(t).split(/[^a-z0-9]+/).filter((x) => x.length > 3)) {
      let h = 0
      for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0
      v[h % DIM] += 1
    }
    const n = Math.hypot(...v) || 1
    return v.map((x) => x / n)
  })
}

const raiz = mkdtempSync(join(tmpdir(), 'bibliotecario-'))
afterAll(() => rmSync(raiz, { recursive: true, force: true }))
const memorias = join(raiz, 'memorias')
const md = (titulo: string, gancho: string, corpo: string, extra = ''): string =>
  `---\nname: x\ndescription: ${gancho}\n${extra}---\n# ${titulo}\n${corpo}\n`
// Layout novo (gatilhos + termos): só estas entram em tema, repetidas e catálogo (D66).
const novo = (termo: string): string => `gatilhos:\n  - "pedido sobre ${termo}"\ntermos:\n  - "${termo}"\n`
const ARQUIVOS: Record<string, string> = {
  'padaria/cardapio.md': md('Cardápio da padaria', 'preços do cardápio', 'Pão francês, sonho e bolo de fubá no cardápio da padaria do bairro.'),
  'padaria/forno.md': md('Forno da padaria', 'horário do forno', 'O forno da padaria liga às cinco; pão francês sai às seis da padaria.'),
  'horta/rega.md': md('Rega da horta', 'irrigação', 'A rega da horta acontece cedo; tomate e alface pedem irrigação diária na horta.', novo('irrigação')),
  'horta/adubo.md': md('Adubo da horta', 'adubação', 'Adubo orgânico na horta a cada mês; tomate e alface crescem melhor na horta.'),
  // solta na raiz, claramente da padaria
  'sonho-recheio.md': md('Recheio do sonho', 'sonho da padaria', 'O sonho da padaria leva creme; pão francês e sonho são os mais vendidos da padaria.', novo('sonho')),
  // repetida quase idêntica dentro da horta
  'horta/rega-copia.md': md('Rega da horta', 'irrigação', 'A rega da horta acontece cedo; tomate e alface pedem irrigação diária na horta.', `modificada: 2026-11-26\n${novo('irrigação')}`),
  // memória "sempre" nunca é tocada
  'idioma.md': md('Idioma', 'sempre', 'Responder em português.', 'sempre: true\n')
}
for (const [rel, conteudo] of Object.entries(ARQUIVOS)) {
  mkdirSync(join(memorias, rel, '..'), { recursive: true })
  writeFileSync(join(memorias, rel), conteudo)
}
const entries: EntradaBibliotecario[] = Object.entries(ARQUIVOS).map(([relPath, body]) => ({
  relPath, title: /# (.+)/.exec(body)![1], hook: /description: (.+)/.exec(body)![1], body, revision: 1, status: 'active',
  createdAt: '2026-10-01T10:00:00Z', updatedAt: '2026-11-01T10:00:00Z'
}))
const preparar = () => prepararBusca(memorias, { hoje: HOJE, embed: embedFalso, cacheDir: join(raiz, 'vetores'), bibliotecario: {} })

function portaFalsa() {
  const propostas: MemoryProposeInput[] = []
  return { propostas, memory: { propose: vi.fn(async (i: MemoryProposeInput) => { propostas.push(i) }), applyPending: vi.fn(async () => undefined) } }
}

describe('planejar a passada', () => {
  it('solta vai para o tema certo, repetida é achada e "sempre" fica de fora', async () => {
    const plano = planejarPassada(entries, await preparar())
    expect(plano.temas).toContainEqual(expect.objectContaining({ relPath: 'sonho-recheio.md', para: 'padaria' }))
    expect(plano.repetidas).toEqual([expect.objectContaining({ fica: 'horta/rega-copia.md', sai: 'horta/rega.md' })])
    expect(plano.temas.some((t) => t.relPath === 'idioma.md')).toBe(false)
    expect(plano.completar.some((c) => c.relPath === 'idioma.md')).toBe(false)
    expect(plano.completar.find((c) => c.relPath === 'padaria/forno.md')).toEqual({ relPath: 'padaria/forno.md', tema: true, datas: true, gatilhos: true })
  })
})

describe('aplicar a passada (modo ligado)', () => {
  it('soma os tokens que a IA informa e mostra no relatório', async () => {
    const plano = planejarPassada(entries, await preparar())
    const { memory } = portaFalsa()
    const perguntar = async (prompt: string) => {
      const caminhos = [...prompt.matchAll(/^### (.+)$/gm)].map((m) => m[1])
      return { texto: JSON.stringify(Object.fromEntries(caminhos.map((c) => [c, { gatilhos: ['muda o preco'] }]))), tokens: 12345 }
    }
    const r = await aplicarPassada(plano, entries, { memory, perguntar, sanitize: async (i) => i, temasExistentes: [], now: HOJE }, { loteIA: 2 })
    expect(r.chamadasIA).toBe(1)
    expect(r.tokensIA).toBe(12345)
    expect(r.mudancas.some((m) => m.acao === 'gatilhos')).toBe(true)
    expect(relatorioMarkdown('ligado', plano, HOJE, r)).toContain('tokens: 12.345')
  })

  it('grava pelo serviço, nunca apaga, junta a repetida e completa datas e gatilhos', async () => {
    const plano = planejarPassada(entries, await preparar())
    const { propostas, memory } = portaFalsa()
    const perguntar = vi.fn(async (prompt: string) => {
      const caminhos = [...prompt.matchAll(/^### (.+)$/gm)].map((m) => m[1])
      return JSON.stringify(Object.fromEntries(caminhos.map((c) => [c, { tema: 'padaria', gatilhos: ['ta caro o pao', 'ta caro o pao', 'muda o preco'], termos: ['pão'] }])))
    })
    const r = await aplicarPassada(plano, entries, { memory, perguntar, sanitize: async (i) => i, temasExistentes: ['horta', 'padaria'], now: HOJE }, { loteIA: 2 })

    expect(propostas.every((p) => p.op === 'update' || (p.op === 'create' && p.relPath === 'bibliotecario/temas.md') || p.op === 'retire')).toBe(true)
    expect(propostas.filter((p) => p.op === 'retire').map((p) => p.relPath)).toEqual(['horta/rega.md'])
    const fica = propostas.find((p) => p.relPath === 'horta/rega-copia.md')!
    expect(lerCampos(fica.body!).substitui).toEqual(['horta/rega.md'])
    // temas ficam só no relatório por padrão: nem o do sentido nem o da IA são gravados
    expect(propostas.every((p) => !lerCampos(p.body ?? '').tema)).toBe(true)
    expect(r.temasSoSugestao).toBe(true)
    // datas vêm do banco (D42); corpo original preservado (D49)
    const forno = propostas.find((p) => p.relPath === 'padaria/forno.md')!
    expect(lerCampos(forno.body!)).toMatchObject({ criada: '2026-10-01', modificada: '2026-11-01' })
    expect(forno.body).toContain('O forno da padaria liga às cinco')
    expect(propostas.every((p) => p.relPath !== 'idioma.md')).toBe(true)
    // um lote só (teto), de 2; o resto fica para a próxima passada
    expect(perguntar).toHaveBeenCalledTimes(1)
    expect(r.mudancas.filter((m) => m.acao === 'gatilhos')).toHaveLength(2)
    expect(r.pendentesIA).toBeGreaterThan(0)
    expect(propostas.every((p) => p.proposedBy === 'bibliotecario')).toBe(true)
    expect(memory.applyPending).toHaveBeenCalledTimes(1)
  })

  it('com gravarTemas, a solta recebe o tema do plano', async () => {
    const plano = { ...planejarPassada(entries, await preparar()), repetidas: [] }
    const { propostas, memory } = portaFalsa()
    const r = await aplicarPassada(plano, entries, { memory, sanitize: async (i) => i, temasExistentes: [], now: HOJE }, { gravarTemas: true })
    expect(lerCampos(propostas.find((p) => p.relPath === 'sonho-recheio.md')!.body!).tema).toBe('padaria')
    expect(r.temasSoSugestao).toBe(false)
  })

  it('tema já declarado não é trocado nem pela IA', async () => {
    const declarada = entries.map((e) => (e.relPath === 'padaria/forno.md' ? { ...e, body: comCampos(e.body, { tema: 'cozinha' }) } : e))
    const plano = { ...planejarPassada(declarada, await preparar()), repetidas: [], temas: [] }
    const { propostas, memory } = portaFalsa()
    const perguntar = async () => JSON.stringify({ 'padaria/forno.md': { tema: 'padaria', gatilhos: ['liga o forno'] } })
    await aplicarPassada(plano, declarada, { memory, perguntar, sanitize: async (i) => i, temasExistentes: [], now: HOJE }, { gravarTemas: true })
    expect(lerCampos(propostas.find((p) => p.relPath === 'padaria/forno.md')!.body!).tema).toBe('cozinha')
  })

  it('memória com gatilhos e sem tema vai para a IA só pelo tema; sem certeza, fica o da pasta (relatório 15/12)', async () => {
    const corpo = (t: string): string => md(t, t, `Texto de ${t}.`, `criada: 2026-10-01\nmodificada: 2026-11-01\n${novo(t)}`)
    const soltas: EntradaBibliotecario[] = ['geral/longo-prazo/forno.md', 'opti/curto-prazo/deploy.md'].map((relPath) => ({
      relPath, title: relPath, hook: relPath, body: corpo(relPath), revision: 1, status: 'active', createdAt: '2026-10-01T10:00:00Z', updatedAt: '2026-11-01T10:00:00Z'
    }))
    const plano = {
      temas: [], repetidas: [], gruposNovos: [], temasParecidos: [], niveis: {}, catalogo: null,
      completar: soltas.map((e) => ({ relPath: e.relPath, tema: true, datas: false, gatilhos: false }))
    } as unknown as Parameters<typeof aplicarPassada>[0]
    const { propostas, memory } = portaFalsa()
    const perguntar = vi.fn(async () => JSON.stringify({
      'geral/longo-prazo/forno.md': { tema: 'padaria', gatilhos: ['outro gatilho'] },
      'opti/curto-prazo/deploy.md': { tema: null, gatilhos: ['x'] }
    }))
    const r = await aplicarPassada(plano, soltas, { memory, perguntar, sanitize: async (i) => i, temasExistentes: [], now: HOJE }, { gravarTemas: true, gravarTemasIA: true })
    expect(perguntar).toHaveBeenCalledTimes(1)
    const forno = lerCampos(propostas.find((p) => p.relPath === 'geral/longo-prazo/forno.md')!.body!)
    expect(forno.tema).toBe('padaria')
    expect(forno.gatilhos).toEqual(['pedido sobre geral/longo-prazo/forno.md']) // gatilhos que já havia ficam
    expect(lerCampos(propostas.find((p) => p.relPath === 'opti/curto-prazo/deploy.md')!.body!).tema).toBe('opti')
    expect(r.pendentesIA).toBe(0)
  })
})

describe('catálogo de temas já no banco (relatório 01/12)', () => {
  it('não tenta criar o catálogo quando o caminho já existe no banco (outro PC ou aposentado), e não conta como falha', async () => {
    const plano = { ...planejarPassada(entries, await preparar()), repetidas: [], temas: [] }
    expect(plano.catalogo).toBeTruthy()
    const { propostas, memory } = portaFalsa()
    const r = await aplicarPassada(plano, entries, { memory, sanitize: async (i) => i, temasExistentes: [], caminhoOcupado: async () => true, now: HOJE })
    expect(propostas.some((p) => p.relPath === 'bibliotecario/temas.md')).toBe(false)
    expect(r.falhas).toBe(0)
  })
})

describe('catálogo de temas (D64/D67)', () => {
  it('sem catálogo, o bibliotecário cria com uma linha por tema; com catálogo, só acrescenta', async () => {
    const plano = { ...planejarPassada(entries, await preparar()), repetidas: [], temas: [], completar: [] }
    expect(plano.catalogo).toMatch(/^---\nname: temas/)
    expect(plano.catalogo).toMatch(/^- horta: horta/m)
    expect(plano.catalogo).not.toMatch(/^- padaria:/m) // só 1 memória da padaria no layout novo
    const { propostas, memory } = portaFalsa()
    await aplicarPassada(plano, entries, { memory, sanitize: async (i) => i, temasExistentes: [], now: HOJE })
    expect(propostas).toMatchObject([{ op: 'create', relPath: 'bibliotecario/temas.md' }])
    const meu = { ...entries[0], relPath: 'bibliotecario/temas.md', body: '- padaria: pão, sonho, fubá\n' }
    const depois = planejarPassada([...entries, meu], await preparar()).catalogo!
    expect(depois.startsWith('- padaria: pão, sonho, fubá\n')).toBe(true)
    expect(depois).toMatch(/^- horta: /m)
    expect(depois.match(/^- padaria:/gm)).toHaveLength(1)
  })
  it('o arquivo do catálogo não entra no layout, nas datas nem nas repetidas', async () => {
    const cat = { ...entries[0], relPath: 'bibliotecario/temas.md', body: '- padaria: pão, sonho\n' }
    const plano = planejarPassada([...entries, cat], await preparar())
    expect(plano.completar.some((c) => c.relPath === cat.relPath)).toBe(false)
    expect(plano.repetidas.some((r) => r.fica === cat.relPath || r.sai === cat.relPath)).toBe(false)
  })
})

describe('datas e pastas genéricas', () => {
  it('memória importada e nunca editada usa a data do arquivo; sem ela, não inventa', () => {
    const imp = { ...entries[0], originAgent: 'import', revision: 1, createdAt: '2026-11-27T09:00:00Z' }
    expect(datasConfiaveis(imp, Date.parse('2025-03-10T00:00:00Z'))).toEqual({ criada: Date.parse('2025-03-10T00:00:00Z'), modificada: Date.parse('2025-03-10T00:00:00Z') })
    expect(datasConfiaveis(imp, null)).toBeNull()
    // editada pelo app depois da importação: o banco vale
    expect(datasConfiaveis({ ...imp, revision: 2 }, null)).toEqual({ criada: Date.parse(imp.createdAt), modificada: Date.parse(imp.updatedAt) })
  })

  it('aplicar não escreve data quando não há data confiável', async () => {
    const importadas = entries.map((e) => ({ ...e, originAgent: 'import' as const }))
    const plano = { ...planejarPassada(importadas, await preparar()), temas: [], repetidas: [] }
    const { propostas, memory } = portaFalsa()
    await aplicarPassada({ ...plano, catalogo: null }, importadas, { memory, sanitize: async (i) => i, temasExistentes: [], now: HOJE, mtime: () => null })
    expect(propostas).toHaveLength(0)
  })

  it('pasta genérica nunca vira destino de tema', async () => {
    mkdirSync(join(memorias, 'projetos'), { recursive: true })
    for (const n of ['a', 'b']) writeFileSync(join(memorias, 'projetos', `${n}.md`), md('Sonho', 'padaria', 'O sonho da padaria e o pão francês da padaria.'))
    try {
      const prep = await prepararBusca(memorias, { hoje: HOJE, embed: embedFalso, cacheDir: join(raiz, 'vetores2'), bibliotecario: { pastasGenericas: PASTAS_GENERICAS } })
      expect(prep.sugestoes.some((s) => s.para === 'projetos')).toBe(false)
      expect(prep.sugestoes).toContainEqual(expect.objectContaining({ id: 'projetos/a.md', para: 'padaria' }))
    } finally {
      rmSync(join(memorias, 'projetos'), { recursive: true, force: true })
    }
  })
})

describe('trava do modo ligado: o texto da memória não muda', () => {
  const antes = '---\nname: x\n---\n# Título\nCorpo original.\n'
  it('só cabeçalho novo: passa; texto alterado: trava; junção só acrescenta no fim', () => {
    expect(textoPreservado(antes, comCampos(antes, { tema: 'opti', gatilhos: ['a'] }), false)).toBe(true)
    expect(textoPreservado(antes, antes.replace('original', 'trocado'), false)).toBe(false)
    expect(textoPreservado(antes, `${antes}\nTexto da repetida.\n`, true)).toBe(true)
    expect(textoPreservado(antes, antes.replace('Corpo', 'Novo corpo'), true)).toBe(false)
  })

  it('o padrão é ligado (ninguém precisa ativar)', () => {
    expect(BIBLIOTECARIO_PADRAO).toBe('ligado')
  })
})

describe('temas que parecem o mesmo (P46)', () => {
  it('nome em outra ordem ou contido no outro, com conteúdo parecido; nome parecido e conteúdo diferente não', () => {
    const cos = (a: string, b: string): number => (a.includes('vendas') || b.includes('vendas') ? 0.2 : 0.8)
    // "2d" × "2d-lens" e "2d" × "assinaturas-2d": empresa × produto, não é o mesmo tema.
    expect(temasQueParecemOMesmo(['2d', '2d-lens', 'assinaturas-2d', '2d-plataforma', 'plataforma-2d', '2d-hub', 'hub', 'horta', 'vendas', 'vendas-2d'], cos)).toEqual([
      { a: '2d-hub', b: 'hub', cos: 0.8 },
      { a: '2d-plataforma', b: 'plataforma-2d', cos: 0.8 }
    ])
  })
})

describe('juiz da resposta da IA', () => {
  it('descarta caminho não pedido, lixo e tema fora do formato', () => {
    const r = lerLayoutIA('ok: {"a.md": {"tema": "Opti Web", "gatilhos": ["x", 3, "x"]}, "b.md": {"gatilhos": []}, "c.md": {"gatilhos": ["y"]}}', new Set(['a.md', 'b.md']))
    expect([...r]).toEqual([['a.md', { gatilhos: ['x'], termos: [] }]])
    expect(lerLayoutIA('não sei', new Set(['a.md'])).size).toBe(0)
  })
})

describe('agenda (regulador com zona morta)', () => {
  const deps = (modo: 'simulacao' | 'ligado' | 'desligado', memory = portaFalsa().memory) => ({
    modo: () => modo,
    memory: () => ({ ...memory, listEntries: async () => entries }),
    memoriesDir: () => memorias,
    relatorioDir: () => join(raiz, 'relatorio'),
    sanitize: async (i: MemoryProposeInput) => i,
    preparar
  })

  it('simulação escreve o relatório e não grava nada; sem mudança, a 2ª passada nem trabalha', async () => {
    const { propostas, memory } = portaFalsa()
    const agenda = new AgendaBibliotecario(deps('simulacao', memory))
    expect((await agenda.passada()).status).toBe('feita')
    expect(propostas).toHaveLength(0)
    expect(readFileSync(join(raiz, 'relatorio', 'ultima-passada.md'), 'utf8')).toContain('nada foi gravado')
    expect(readdirSync(join(raiz, 'relatorio', 'historico')).filter((n) => n.endsWith('.md'))).toHaveLength(1)
    expect((await agenda.passada()).status).toBe('sem-mudanca')
    // "Organizar agora": roda mesmo sem mudança, e a frase para o usuário sai em linguagem simples.
    const forcada = await agenda.passada({ forcar: true })
    expect(forcada.status).toBe('feita')
    expect(mensagemDaPassada(forcada).message).toMatch(/Simulação feita/)
    expect(mensagemDaPassada({ status: 'feita', modo: 'ligado', resultado: { mudancas: [{} as never, {} as never], pendentesIA: 0, chamadasIA: 0, tokensIA: 0, falhas: 0 } }).message).toBe('Organização feita: 2 memórias ajustadas.')
    expect(mensagemDaPassada({ status: 'ocupado' }).ok).toBe(false)
  })

  it('com a thread do bibliotecário, a passada usa o plano dela e não monta a busca aqui', async () => {
    const { memory } = portaFalsa()
    const pedidos: Array<{ dir: string; n: number }> = []
    const planejar = async (dir: string, es: readonly EntradaBibliotecario[], o?: OpcoesPassada) => {
      pedidos.push({ dir, n: es.length })
      // A cópia simples que vai para a thread: mesmo plano que o feito aqui.
      return planejarComPreparo(await preparar(), entradasParaThread(es), o)
    }
    const naoMonta = async (): Promise<never> => {
      throw new Error('montou a busca no processo principal')
    }
    const agenda = new AgendaBibliotecario({ ...deps('simulacao', memory), preparar: naoMonta, planejar })
    expect((await agenda.passada()).status).toBe('feita')
    expect(pedidos).toEqual([{ dir: memorias, n: entries.length }])
  })

  it('desligado não faz nada', async () => {
    expect((await new AgendaBibliotecario(deps('desligado')).passada()).status).toBe('desligado')
  })

  it('com lote da IA pendente, a próxima passada vem em 1 minuto; sem pendência, em 1 hora', async () => {
    const { memory } = portaFalsa()
    const perguntar = async (prompt: string) => JSON.stringify(Object.fromEntries([...prompt.matchAll(/^### (.+)$/gm)].map((m) => [m[1], { gatilhos: ['a', 'b', 'c'], termos: [] }])))
    const agenda = new AgendaBibliotecario({ ...deps('ligado', memory), perguntar, opcoes: { loteIA: 1 } })
    expect(agenda.proximaEspera()).toBe(60 * 60_000)
    await agenda.passada()
    expect(agenda.proximaEspera()).toBe(60_000)
  })
})

describe('travas das repetidas (P55)', () => {
  it('mesma coisa reescrita: junta', () => {
    expect(pareceRepetida('A padaria abre às 6h e fecha às 20h; domingo abre às 7h', 'Obs.: a padaria abre às 6h e fecha às 20h; domingo abre às 7h (anotei de novo)')).toBe(true)
  })
  it('contradição (número diferente): não junta', () => {
    expect(pareceRepetida('A padaria abre às 6h e fecha às 20h', 'A padaria abre às 7h e fecha às 20h (mudou)')).toBe(false)
  })
  it('memórias diferentes do mesmo projeto: não junta, mesmo sem números', () => {
    expect(pareceRepetida('Marketplace do cliente integra com a plataforma só pela API pública', 'Cobrança da plataforma é de dois por cento sobre as entregas, receita vai para o instituto')).toBe(false)
  })
})
