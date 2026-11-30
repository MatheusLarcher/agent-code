// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { resumoDoUso } from './registroUso'

describe('resumo do uso (painel do Monitor: tempos médios)', () => {
  it('achar memória só onde alguma entrou; escolha em todas; resposta pelo turn-timing; ignora subagente, linha quebrada e o que passou de 7 dias', () => {
    const agora = Date.parse('2026-11-29T20:00:00')
    const em = (h: number): string => new Date(agora - h * 3_600_000).toISOString()
    const uso = [
      JSON.stringify({ em: em(1), sujeito: 'user', enviadas: ['a'], msTotal: 200 }),
      JSON.stringify({ em: em(2), sujeito: 'user', enviadas: [], msTotal: 4000 }),
      JSON.stringify({ em: em(3), sujeito: 'user', enviadas: ['b'], msTotal: 600 }),
      JSON.stringify({ em: em(24 * 9), sujeito: 'user', enviadas: ['c'], msTotal: 99999 }),
      JSON.stringify({ em: em(1), sujeito: 'subagent', enviadas: ['d'], msTotal: 1 }),
      '{quebrada'
    ].join('\n')
    const sessoes = [
      JSON.stringify({ at: em(1), event: 'turn-timing', ms: { firstDelta: 3000, result: 10000 } }),
      JSON.stringify({ at: em(2), event: 'turn-timing', ms: { result: 20000 } }),
      JSON.stringify({ at: em(2), event: 'outro', ms: { result: 1 } })
    ].join('\n')
    const r = resumoDoUso(uso, sessoes, agora)
    expect(r.hoje).toEqual({ mensagens: 3, msAcharMemoria: 400, msEscolha: 1600, msComecarResposta: 3000, msResposta: 15000 })
    expect(r.semana.msAcharMemoria).toBe(400)
  })
})
