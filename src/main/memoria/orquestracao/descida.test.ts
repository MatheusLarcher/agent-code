// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { montarCatalogo } from './catalogo'
import { descerPorNivel, ligadaAoPedido } from './descida'
import { lerModeloEscolha } from './escolhaModelo'
import type { FichaMemoria } from './fichas'
import { montarGrafos } from './grafo'
import { montarSentido } from './sentido'
import modeloRaw from './modeloEscolha.json'

const HOJE = Date.UTC(2026, 11, 1)
function ficha(id: string, tema: string, titulo: string, texto: string): FichaMemoria {
  return {
    id, tema, temaDeclarado: true, nivel: 'curto', titulo, gancho: titulo, texto, criadaEm: HOJE - 3 * 86_400_000, modificadaEm: null,
    ultimoUsoEm: null, sempre: false, categoria: null, importancia: 3, gatilhos: [], termos: [], contradiz: [], relacionadas: [], substitui: []
  }
}

// Vetores de mentira: cada texto vira contagem de 3 assuntos (zabbix/lens, banco/alunos, outro), normalizada.
const vetor = (t: string): number[] => {
  const s = t.toLowerCase()
  const v = [(s.match(/zabbix|lens|painel|vps/g) ?? []).length, (s.match(/banco|alunos|matr|tabela|itp/g) ?? []).length, 0.3]
  const n = Math.hypot(...v)
  return v.map((x) => x / n)
}

describe('descida — tema pela palavra do catálogo na mensagem', () => {
  it('"o banco de dados do ITP" numa conversa cheia de 2D Lens: tema itp, não 2d-lens', async () => {
    const fichas = [
      ...['token', 'filtro', 'abas', 'leitura', 'vps'].map((n) => ficha(`2d-lens/${n}.md`, '2d-lens', `Zabbix ${n}`, `Painel Zabbix do Lens na VPS: ${n}`)),
      ficha('itp/alunos.md', 'itp', 'Tabela de alunos do ERP', 'o banco do itp guarda a matrícula na tabela alunos'),
      ficha('itp/soft-delete.md', 'itp', 'Soft delete no ERP', 'tabelas do banco do itp usam soft delete')
    ]
    const vetores = new Map(fichas.map((f) => [f.id, vetor(`${f.titulo} ${f.texto}`)]))
    const sentido = montarSentido(fichas, vetores, async (ts) => ts.map(vetor))
    const ctx = { fichas, catalogo: montarCatalogo(fichas), sentido, grafos: montarGrafos(fichas, sentido), hoje: HOJE }
    const conversa = 'o painel do Zabbix no Lens, o token da VPS, os filtros do painel Zabbix, as abas do Lens'
    const modelo = lerModeloEscolha(modeloRaw)
    const catalogo = new Map([['itp', ['itp', 'erp']], ['2d-lens', ['lens', 'zabbix']]])

    const sem = await descerPorNivel('Vamos entender o banco de dados do ITP', conversa, ctx, modelo, {})
    expect(sem.tema).toBe('2d-lens') // sem o catálogo, a conversa ganha (o defeito)

    const com = await descerPorNivel('Vamos entender o banco de dados do ITP', conversa, ctx, modelo, { palavrasPorTema: catalogo })
    expect(com.tema).toBe('itp')
    expect(com.temaPor).toBe('palavras-chave')

    // Palavra do catálogo só na CONVERSA não manda (a mensagem "pode seguir" segue a votação).
    const continua = await descerPorNivel('pode seguir', `${conversa} e o banco do itp`, ctx, modelo, { palavrasPorTema: catalogo })
    expect(continua.tema).not.toBe('itp')
  })
})

describe('descida — certeza só com ligação ao pedido', () => {
  it('memória que só a conversa puxa (159º pelo pedido) não é decidida sozinha; "pode seguir" segue a conversa', () => {
    // Os números do caso real (01/12): token do Zabbix para "eu tenho alguma skill de banco de dados?".
    expect(ligadaAoPedido({ rSemPedido: 92, rLexPedido: 99 }, true)).toBe(false)
    expect(ligadaAoPedido({ rSemPedido: 3, rLexPedido: 99 }, true)).toBe(true)
    expect(ligadaAoPedido({ rSemPedido: 99, rLexPedido: 12 }, true)).toBe(true)
    // Pedido sem assunto próprio: a conversa manda, como foi calibrado.
    expect(ligadaAoPedido({ rSemPedido: 92, rLexPedido: 99 }, false)).toBe(true)
  })
})

describe('descida — a conversa mantém o tema que o usuário disse', () => {
  it('"neon? não está na VPS?" depois de "o banco do ITP": continua itp, mesmo com memórias de VPS em 2d-lens', async () => {
    const fichas = [
      ...['token', 'filtro', 'abas', 'leitura', 'vps'].map((n) => ficha(`2d-lens/${n}.md`, '2d-lens', `Zabbix ${n} na VPS`, `Painel Zabbix do Lens na VPS 187: ${n}`)),
      ficha('itp/alunos.md', 'itp', 'Tabela de alunos do ERP', 'o banco do itp guarda a matrícula na tabela alunos')
    ]
    const vetores = new Map(fichas.map((f) => [f.id, vetor(`${f.titulo} ${f.texto}`)]))
    const sentido = montarSentido(fichas, vetores, async (ts) => ts.map(vetor))
    const ctx = { fichas, catalogo: montarCatalogo(fichas), sentido, grafos: montarGrafos(fichas, sentido), hoje: HOJE }
    const modelo = lerModeloEscolha(modeloRaw)
    const conversa = 'o painel do Zabbix no Lens, o token da VPS'
    const semMemoria = await descerPorNivel('neon? não está na VPS?', conversa, ctx, modelo, {})
    expect(semMemoria.tema).toBe('2d-lens') // sem lembrar o tema da conversa (o defeito)
    const comMemoria = await descerPorNivel('neon? não está na VPS?', conversa, ctx, modelo, { temaDaConversa: 'itp' })
    expect(comMemoria.tema).toBe('itp')
    expect(comMemoria.temaPor).toBe('conversa')
    expect(comMemoria.injetar.every((id) => id.startsWith('itp/'))).toBe(true)
    // Palavra de outro tema na mensagem troca o tema da conversa.
    const troca = await descerPorNivel('e o painel do Zabbix?', conversa, ctx, modelo, { temaDaConversa: 'itp', palavrasPorTema: new Map([['2d-lens', ['zabbix']]]) })
    expect(troca.tema).toBe('2d-lens')
  })
})

