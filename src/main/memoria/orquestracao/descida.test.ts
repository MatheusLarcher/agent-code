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

// Vetores de mentira: cada texto vira contagem de 3 assuntos (monitor/painel, banco/alunos, outro), normalizada.
const vetor = (t: string): number[] => {
  const s = t.toLowerCase()
  const v = [(s.match(/monitor|painel|vps/g) ?? []).length, (s.match(/banco|alunos|matr|tabela|erp/g) ?? []).length, 0.3]
  const n = Math.hypot(...v)
  return v.map((x) => x / n)
}

describe('descida — tema pela palavra do catálogo na mensagem', () => {
  it('"o banco de dados do ERP" numa conversa cheia de outro projeto: tema erp, não painel', async () => {
    const fichas = [
      ...['token', 'filtro', 'abas', 'leitura', 'vps'].map((n) => ficha(`painel/${n}.md`, 'painel', `Monitor ${n}`, `Painel do monitor na VPS: ${n}`)),
      ficha('erp/alunos.md', 'erp', 'Tabela de alunos do ERP', 'o banco do erp guarda a matrícula na tabela alunos'),
      ficha('erp/soft-delete.md', 'erp', 'Soft delete no ERP', 'tabelas do banco do erp usam soft delete')
    ]
    const vetores = new Map(fichas.map((f) => [f.id, vetor(`${f.titulo} ${f.texto}`)]))
    const sentido = montarSentido(fichas, vetores, async (ts) => ts.map(vetor))
    const ctx = { fichas, catalogo: montarCatalogo(fichas), sentido, grafos: montarGrafos(fichas, sentido), hoje: HOJE }
    const conversa = 'o painel do Monitor, o token da VPS, os filtros do painel do Monitor, as abas do Painel'
    const modelo = lerModeloEscolha(modeloRaw)
    const catalogo = new Map([['erp', ['erp']], ['painel', ['painel', 'monitor']]])

    const sem = await descerPorNivel('Vamos entender o banco de dados do ERP', conversa, ctx, modelo, {})
    expect(sem.tema).toBe('painel') // sem o catálogo, a conversa ganha (o defeito)

    const com = await descerPorNivel('Vamos entender o banco de dados do ERP', conversa, ctx, modelo, { palavrasPorTema: catalogo })
    expect(com.tema).toBe('erp')
    expect(com.temaPor).toBe('palavras-chave')

    // Palavra do catálogo só na CONVERSA não manda (a mensagem "pode seguir" segue a votação).
    const continua = await descerPorNivel('pode seguir', `${conversa} e o banco do erp`, ctx, modelo, { palavrasPorTema: catalogo })
    expect(continua.tema).not.toBe('erp')
  })
})

describe('descida — certeza só com ligação ao pedido', () => {
  it('memória que só a conversa puxa (159º pelo pedido) não é decidida sozinha; "pode seguir" segue a conversa', () => {
    // Os números do caso real (01/12): token do monitor para "eu tenho alguma skill de banco de dados?".
    expect(ligadaAoPedido({ rSemPedido: 92, rLexPedido: 99 }, true)).toBe(false)
    expect(ligadaAoPedido({ rSemPedido: 3, rLexPedido: 99 }, true)).toBe(true)
    expect(ligadaAoPedido({ rSemPedido: 99, rLexPedido: 12 }, true)).toBe(true)
    // Pedido sem assunto próprio: a conversa manda, como foi calibrado.
    expect(ligadaAoPedido({ rSemPedido: 92, rLexPedido: 99 }, false)).toBe(true)
  })
})

describe('descida — a conversa mantém o tema que o usuário disse', () => {
  it('"neon? não está na VPS?" depois de "o banco do ERP": continua erp, mesmo com memórias de VPS em outro tema', async () => {
    const fichas = [
      ...['token', 'filtro', 'abas', 'leitura', 'vps'].map((n) => ficha(`painel/${n}.md`, 'painel', `Monitor ${n} na VPS`, `Painel do monitor na VPS 9: ${n}`)),
      ficha('erp/alunos.md', 'erp', 'Tabela de alunos do ERP', 'o banco do erp guarda a matrícula na tabela alunos')
    ]
    const vetores = new Map(fichas.map((f) => [f.id, vetor(`${f.titulo} ${f.texto}`)]))
    const sentido = montarSentido(fichas, vetores, async (ts) => ts.map(vetor))
    const ctx = { fichas, catalogo: montarCatalogo(fichas), sentido, grafos: montarGrafos(fichas, sentido), hoje: HOJE }
    const modelo = lerModeloEscolha(modeloRaw)
    const conversa = 'o painel do Monitor, o token da VPS'
    const semMemoria = await descerPorNivel('neon? não está na VPS?', conversa, ctx, modelo, {})
    expect(semMemoria.tema).toBe('painel') // sem lembrar o tema da conversa (o defeito)
    const comMemoria = await descerPorNivel('neon? não está na VPS?', conversa, ctx, modelo, { temaDaConversa: 'erp' })
    expect(comMemoria.tema).toBe('erp')
    expect(comMemoria.temaPor).toBe('conversa')
    expect(comMemoria.injetar.every((id) => id.startsWith('erp/'))).toBe(true)
    // Palavra de outro tema na mensagem troca o tema da conversa.
    const troca = await descerPorNivel('e o painel do monitor?', conversa, ctx, modelo, { temaDaConversa: 'erp', palavrasPorTema: new Map([['painel', ['monitor']]]) })
    expect(troca.tema).toBe('painel')
    // Só o tema dito NA MENSAGEM fica guardado; o herdado da conversa não vira "dito".
    expect(troca.temaDaMensagem).toBe(true)
    expect(comMemoria.temaDaMensagem).toBe(false)
  })

  it('solta o tema guardado quando nenhuma candidata da busca é dele (tema errado preso, 01/12 16:31)', async () => {
    const fichas = [
      ...Array.from({ length: 24 }, (_, i) => ficha(`painel/m${i}.md`, 'painel', `Monitor da VPS item ${i}`, `Painel do monitor na VPS, alerta ${i} do zabbix`)),
      ficha('erp/alunos.md', 'erp', 'Tabela de alunos', 'matrícula guardada na tabela alunos')
    ]
    const vetores = new Map(fichas.map((f) => [f.id, vetor(`${f.titulo} ${f.texto}`)]))
    const sentido = montarSentido(fichas, vetores, async (ts) => ts.map(vetor))
    const ctx = { fichas, catalogo: montarCatalogo(fichas), sentido, grafos: montarGrafos(fichas, sentido), hoje: HOJE }
    const d = await descerPorNivel('o alerta do zabbix no monitor da VPS', 'painel do monitor', ctx, lerModeloEscolha(modeloRaw), { temaDaConversa: 'erp' })
    expect(d.soltouTemaDaConversa).toBe(true)
    expect(d.tema).not.toBe('erp')
  })
})

