import { describe, expect, it } from 'vitest'
import type { SuporteMaquina } from '../../shared/suporteRemoto'
import { CREDENCIAL_KEY, cofreDaCredencial } from './credencial'
import { HISTORICO_KEY, criarHistorico, resolverAlvo } from './historico'

/** O banco de chaves desta máquina, em memória: sobrevive a "reiniciar" (criar de novo). */
function banco(): { read: (k: string) => Promise<string | null>; write: (k: string, v: string) => Promise<void>; dados: Map<string, string> } {
  const dados = new Map<string, string>()
  return { dados, read: async (k) => dados.get(k) ?? null, write: async (k, v) => void dados.set(k, v) }
}

const conexao = (codigo: string, pc = 'PC-RECEPCAO') => ({ codigo, pc, sistema: 'windows 11' })

describe('suporte remoto: histórico de máquinas', () => {
  it('conectar grava, reconectar atualiza e reiniciar mantém (mais recente primeiro)', async () => {
    const kv = banco()
    let agora = 1_000
    const historico = criarHistorico({ ...kv, agora: () => agora })
    await historico.registrarConexao(conexao('111111111', 'PC-A'))
    agora = 2_000
    await historico.registrarConexao(conexao('222222222', 'PC-B'))
    await historico.renomear('111111111', 'Recepção — Dra. Ana')
    agora = 3_000
    await historico.registrarConexao(conexao('111111111', 'PC-A-NOVO'))

    const reaberto = criarHistorico(kv)
    const lista = await reaberto.listar()
    expect(lista.map((m) => m.codigo)).toEqual(['111111111', '222222222'])
    expect(lista[0]).toEqual({
      codigo: '111111111',
      pc: 'PC-A-NOVO',
      apelido: 'Recepção — Dra. Ana',
      sistema: 'windows 11',
      ultimaConexao: 3_000,
      confiavel: false,
      recursos: []
    })
  })

  it('a confiança liga com os recursos e desliga zerando; renomear limpa o texto; remover tira só a máquina', async () => {
    const historico = criarHistorico(banco())
    await historico.registrarConexao(conexao('111111111'))
    await historico.registrarConexao(conexao('222222222'))
    expect(await historico.atualizarConfianca('111111111', true, ['arquivos', 'tela', 'comandos'])).toBe(true)
    expect((await historico.listar()).find((m) => m.codigo === '111111111')).toMatchObject({ confiavel: true, recursos: ['tela', 'comandos', 'arquivos'] })
    await historico.atualizarConfianca('111111111', false, ['tela'])
    expect((await historico.listar()).find((m) => m.codigo === '111111111')).toMatchObject({ confiavel: false, recursos: [] })

    await historico.renomear('222222222', '  Caixa\n\t2  ')
    expect((await historico.listar()).find((m) => m.codigo === '222222222')?.apelido).toBe('Caixa 2')
    expect(await historico.renomear('999999999', 'x')).toBe(false)

    expect(await historico.remover('222222222')).toBe(true)
    expect(await historico.remover('222222222')).toBe(false)
    expect((await historico.listar()).map((m) => m.codigo)).toEqual(['111111111'])
  })

  it('avisa a tela a cada mudança e descarta linha torta sem perder o resto', async () => {
    const kv = banco()
    kv.dados.set(HISTORICO_KEY, JSON.stringify([{ codigo: 'abc' }, { codigo: '333333333', pc: 'PC-C', apelido: 7, sistema: 'w', ultimaConexao: 5, confiavel: 'sim', recursos: ['tela', 'foguete'] }]))
    const historico = criarHistorico(kv)
    const avisos: SuporteMaquina[][] = []
    historico.onChange((lista) => avisos.push(lista))
    expect(await historico.listar()).toEqual([{ codigo: '333333333', pc: 'PC-C', apelido: '', sistema: 'w', ultimaConexao: 5, confiavel: false, recursos: [] }])
    await historico.renomear('333333333', 'Loja')
    expect(avisos).toHaveLength(1)
    expect(avisos[0][0].apelido).toBe('Loja')
  })

  it('o histórico não guarda segredo nenhum', async () => {
    const kv = banco()
    const historico = criarHistorico(kv)
    await historico.registrarConexao(conexao('111111111'))
    expect(Object.keys(JSON.parse(kv.dados.get(HISTORICO_KEY) ?? '[]')[0]).sort()).toEqual(['apelido', 'codigo', 'confiavel', 'pc', 'recursos', 'sistema', 'ultimaConexao'])
  })
})

describe('suporte remoto: o que o técnico diz vira código', () => {
  const maquinas: SuporteMaquina[] = [
    { codigo: '111111111', pc: 'PC-RECEPCAO', apelido: 'Recepção — Dra. Ana', sistema: 'windows 11', ultimaConexao: 2, confiavel: true, recursos: ['tela'] },
    { codigo: '222222222', pc: 'CAIXA-01', apelido: '', sistema: 'windows 10', ultimaConexao: 1, confiavel: false, recursos: [] },
    { codigo: '333333333', pc: 'CAIXA-02', apelido: '', sistema: 'windows 10', ultimaConexao: 0, confiavel: false, recursos: [] }
  ]

  it('código com espaço passa direto; apelido ou PC sem acento nem caixa vira o código', () => {
    expect(resolverAlvo('482 917-305', [])).toEqual({ ok: true, codigo: '482917305' })
    expect(resolverAlvo('recepcao', maquinas)).toEqual({ ok: true, codigo: '111111111' })
    expect(resolverAlvo('RECEPÇÃO — DRA. ANA', maquinas)).toEqual({ ok: true, codigo: '111111111' })
    expect(resolverAlvo('caixa-01', maquinas)).toEqual({ ok: true, codigo: '222222222' })
  })

  it('mais de uma ou nenhuma: devolve a pergunta, sem chutar', () => {
    const varias = resolverAlvo('caixa', maquinas)
    expect(varias).toMatchObject({ ok: false, mensagem: expect.stringContaining('CAIXA-01') })
    expect(varias.ok === false && varias.mensagem).toContain('CAIXA-02')
    expect(resolverAlvo('farmácia', maquinas)).toMatchObject({ ok: false, mensagem: expect.stringContaining('Nenhuma máquina') })
    // 8 dígitos que cabem dentro de um código do histórico: é erro de leitura, não aquela máquina.
    expect(resolverAlvo('11111111', maquinas)).toMatchObject({ ok: false, mensagem: expect.stringContaining('9 dígitos') })
  })
})

describe('suporte remoto: credencial deste PC no cofre', () => {
  const codec = (disponivel = true) => ({
    available: () => disponivel,
    encrypt: (t: string) => Buffer.from(`cifrado:${t}`).toString('base64'),
    decrypt: (b: string) => {
      const t = Buffer.from(b, 'base64').toString()
      if (!t.startsWith('cifrado:')) throw new Error('indecifrável')
      return t.slice('cifrado:'.length)
    }
  })

  it('cria uma vez (256 bits), guarda só cifrada e reabre igual depois de reiniciar', async () => {
    const kv = banco()
    const cofre = cofreDaCredencial({ ...kv, codec: codec() })
    const [a, b] = await Promise.all([cofre.obter(), cofre.obter()])
    expect(a).not.toBeNull()
    expect(b).toEqual(a)
    expect(a?.id).toMatch(/^[A-Za-z0-9_-]{16,64}$/)
    expect(a?.segredo).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const guardado = kv.dados.get(CREDENCIAL_KEY) ?? ''
    expect(Object.keys(JSON.parse(guardado))).toEqual(['enc'])
    expect(guardado).not.toContain(a?.segredo ?? '-')
    expect(await cofreDaCredencial({ ...kv, codec: codec() }).obter()).toEqual(a)
  })

  it('sem a proteção do sistema: não há credencial e nada é gravado', async () => {
    const kv = banco()
    expect(await cofreDaCredencial({ ...kv, codec: codec(false) }).obter()).toBeNull()
    expect(kv.dados.size).toBe(0)
  })

  it('valor indecifrável vira credencial nova, nunca texto puro', async () => {
    const kv = banco()
    kv.dados.set(CREDENCIAL_KEY, JSON.stringify({ enc: Buffer.from('lixo').toString('base64') }))
    const nova = await cofreDaCredencial({ ...kv, codec: codec() }).obter()
    expect(nova?.segredo).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(kv.dados.get(CREDENCIAL_KEY)).not.toContain(nova?.segredo ?? '-')
  })
})
