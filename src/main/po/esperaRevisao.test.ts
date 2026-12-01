// @vitest-environment node
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { BoardItem } from '../../shared/ipc'
import { ESPERA_MAX_IA, lerVeredito, respostasDepois, RevisaoEspera, trechosDoCartao } from './esperaRevisao'

const H = 3_600_000
const AGORA = Date.parse('2026-11-30T15:00:00Z')

function cartao(id: string, titulo: string, horas: number): BoardItem {
  return {
    id, projectId: 'p', projectCwd: 'C:/p', conversationId: 'c1', origin: 'po', sourceId: id, sourceTitle: titulo, sourceStatus: 'pending',
    activeForm: null, seq: 0, poTitle: titulo, poNote: null, poStatus: 'pending', poReason: 'aguardando autorização do usuário', poAt: null,
    poUserAction: `Autorizar: ${titulo}`, poReplyKind: null, dismissedAt: null, revision: 1, parentId: null,
    createdAt: new Date(AGORA - horas * H).toISOString(), updatedAt: new Date(AGORA - horas * H).toISOString()
  } as unknown as BoardItem
}

describe('revisão dos cartões que esperam você — a matemática', () => {
  it('trechos do cartão: as linhas que falam dele; item de lista leva o cabeçalho (onde costuma estar o "já feito")', () => {
    const textos = ['**Já publicado no site** (o GitHub e o PC estão iguais):\n\n- Versão para celular: topo enxuto, barra embaixo.\n- Materiais: papéis de parede.', 'O banco ainda não foi feito.']
    expect(trechosDoCartao('Publicar a versão de celular do Brandcenter', textos)).toEqual(['**Já publicado no site** (o GitHub e o PC estão iguais): - Versão para celular: topo enxuto, barra embaixo.'])
    expect(trechosDoCartao('Trocar a música do reel do Lens', textos)).toEqual([])
  })

  it('só as respostas a pedidos feitos DEPOIS do cartão', () => {
    const msgs = [
      { kind: 'user', ts: 100, text: 'antes' }, { kind: 'assistant-text', text: 'resposta antiga' },
      { kind: 'user', ts: 300, text: 'depois' }, { kind: 'assistant-text', text: 'resposta nova' },
      { kind: 'user', ts: 400, text: 'automática', injected: true }
    ]
    expect(respostasDepois(msgs, 200)).toEqual(['resposta nova'])
  })

  it('lê o veredito da IA; fora do formato não vale', () => {
    expect(lerVeredito('RESOLVIDO | publicado em 28/11')).toEqual({ sinal: 'resolvido', motivo: 'publicado em 28/11' })
    expect(lerVeredito('obsoleto | acesso ao GitHub foi descartado')).toMatchObject({ sinal: 'obsoleto' })
    expect(lerVeredito('CONTINUA | falta a senha')).toMatchObject({ sinal: 'parado' })
    expect(lerVeredito('Acho que já foi feito.')).toBeNull()
  })
})

describe('RevisaoEspera', () => {
  function montar(cards: BoardItem[], resposta = 'OBSOLETO | a decisão mudou') {
    const enviar = vi.fn()
    const perguntar = vi.fn(async () => resposta)
    const r = new RevisaoEspera({
      cartoes: async () => cards,
      mensagens: async () => [],
      memorias: async () => [{ titulo: 'acesso ao GitHub foi descartado', texto: '...' }],
      perguntar,
      enviar,
      arquivoCache: join(mkdtempSync(join(tmpdir(), 'espera-')), 'cache.json'),
      agora: () => AGORA
    })
    return { r, enviar, perguntar }
  }

  it('parado há 24 h+ vai à IA (uma vez por dia por cartão) e ao aviso; o recente fica de fora', async () => {
    const { r, enviar, perguntar } = montar([cartao('a', 'Criar organização no GitHub', 72), cartao('b', 'Coisa recente', 2)])
    await r.revisar('c1', 'C:/p')
    expect(perguntar).toHaveBeenCalledTimes(1)
    expect(enviar).toHaveBeenCalledWith('c1', [expect.objectContaining({ cardId: 'a', sinal: 'obsoleto', motivo: 'a decisão mudou', ia: true, horas: 72 })])
    await r.revisar('c1', 'C:/p') // mesmo dia, cartão igual: usa o cache
    expect(perguntar).toHaveBeenCalledTimes(1)
  })

  it(`no máximo ${ESPERA_MAX_IA} chamadas à IA por revisão; os outros entram como "parado"`, async () => {
    const cards = Array.from({ length: ESPERA_MAX_IA + 3 }, (_, i) => cartao(`c${i}`, `Tarefa número ${i}`, 50))
    const { r, enviar, perguntar } = montar(cards, 'CONTINUA | falta resposta')
    await r.revisar('c1', 'C:/p')
    expect(perguntar).toHaveBeenCalledTimes(ESPERA_MAX_IA)
    expect(enviar.mock.calls[0][1]).toHaveLength(ESPERA_MAX_IA + 3)
    expect(enviar.mock.calls[0][1].every((i: { sinal: string }) => i.sinal === 'parado')).toBe(true)
  })

  it('lê também as outras conversas do projeto: o feito costuma estar noutra conversa (30/11)', async () => {
    const card = cartao('a', 'Publicar a versão de celular do Brandcenter', 70)
    let pergunta = ''
    const r = new RevisaoEspera({
      cartoes: async () => [card],
      mensagens: async () => [],
      outrasConversas: async () => [[{ kind: 'user', ts: AGORA - H, text: 'onde paramos?' }, { kind: 'assistant-text', text: 'Já publicado no site: versão para celular do Brandcenter.' }]],
      memorias: async () => [],
      perguntar: async (p) => ((pergunta = p), 'RESOLVIDO | publicado no site'),
      enviar: vi.fn(),
      arquivoCache: join(mkdtempSync(join(tmpdir(), 'espera-')), 'cache.json'),
      agora: () => AGORA
    })
    await r.revisar('c1', 'C:/p')
    expect(pergunta).toContain('Já publicado no site: versão para celular do Brandcenter.')
  })

  it('sem cartão esperando, não manda aviso nem gasta IA', async () => {
    const { r, enviar, perguntar } = montar([])
    await r.revisar('c1', 'C:/p')
    expect(enviar).not.toHaveBeenCalled()
    expect(perguntar).not.toHaveBeenCalled()
  })
})
