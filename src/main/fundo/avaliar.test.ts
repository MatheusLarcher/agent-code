import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { avaliar, type FatosFundo } from './avaliar'
import { coletarFatos } from './fatos'
import { LEMBRETE_FUNDO, lembreteFundo } from './lembrete'
import type { TrabalhoFundo } from './tipos'

function trabalho(p: Partial<TrabalhoFundo> = {}): TrabalhoFundo {
  return {
    id: 't1', convId: 'c1', cwd: 'C:\\p', titulo: 'Books', objetivo: '66 books', retomar: 'python gerar.py',
    pid: 100, log: 'C:\\p\\progresso.log', marcaFim: 'TUDO PRONTO', paradoMin: 20, estado: 'ativo',
    criadoEm: '2026-12-01T00:00:00.000Z', atualizadoEm: '2026-12-01T00:00:00.000Z', retomadas: 0,
    acordadoEm: null, ultimoMotivo: null, pendente: null, ...p
  }
}

const AGORA = Date.parse('2026-12-01T12:00:00.000Z')
const fatos = (p: Partial<FatosFundo> = {}): FatosFundo => ({ pidVivo: true, logExiste: true, logMtimeMs: AGORA - 60_000, logFim: 'book 10/66', ...p })

describe('avaliar', () => {
  it('marca de fim no log vence tudo (mesmo pid morto)', () => {
    expect(avaliar(trabalho(), fatos({ pidVivo: false, logFim: 'x\nTUDO PRONTO\n' }), AGORA)).toEqual({ tipo: 'terminou' })
  })
  it('pid informado e morto → parou', () => {
    expect(avaliar(trabalho(), fatos({ pidVivo: false }), AGORA)).toEqual({ tipo: 'parou', motivo: 'o processo 100 não existe mais' })
  })
  it('sem pid, log parado além do limite → parou', () => {
    const s = avaliar(trabalho({ pid: null }), fatos({ pidVivo: null, logMtimeMs: AGORA - 30 * 60_000 }), AGORA)
    expect(s.tipo).toBe('parou')
  })
  it('pid vivo e log parado → travado', () => {
    const s = avaliar(trabalho(), fatos({ logMtimeMs: AGORA - 25 * 60_000 }), AGORA)
    expect(s).toMatchObject({ tipo: 'travado' })
  })
  it('sem pid e sem log → incerto', () => {
    expect(avaliar(trabalho({ pid: null, log: null }), fatos({ pidVivo: null, logExiste: false, logMtimeMs: null, logFim: '' }), AGORA)).toEqual({ tipo: 'incerto' })
  })
  it('pid vivo e log recente → rodando; regex inválida não quebra', () => {
    expect(avaliar(trabalho({ marcaFim: '(' }), fatos(), AGORA)).toEqual({ tipo: 'rodando' })
  })
})

describe('coletarFatos', () => {
  it('pid do próprio processo vivo; pid inexistente morto; lê só o fim do log', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fundo-fatos-'))
    try {
      const log = join(dir, 'p.log')
      writeFileSync(log, `${'a'.repeat(10_000)}\nFIM`, 'utf8')
      const vivo = await coletarFatos(trabalho({ pid: process.pid, log }))
      expect(vivo.pidVivo).toBe(true)
      expect(vivo.logExiste).toBe(true)
      expect(vivo.logFim.length).toBe(4096)
      expect(vivo.logFim.endsWith('\nFIM')).toBe(true)
      const morto = await coletarFatos(trabalho({ pid: 2_147_000_000, log: join(dir, 'nao.log') }))
      expect(morto).toEqual({ pidVivo: false, logExiste: false, logMtimeMs: null, logFim: '' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('lembreteFundo', () => {
  it('avisa em segundo plano, Monitor e comandos destacados', () => {
    expect(lembreteFundo('Bash', { command: 'x', run_in_background: true })).toBe(LEMBRETE_FUNDO)
    expect(lembreteFundo('PowerShell', { command: 'Start-Process python gerar.py' })).toBe(LEMBRETE_FUNDO)
    expect(lembreteFundo('Bash', { command: 'nohup python a.py &' })).toBe(LEMBRETE_FUNDO)
    expect(lembreteFundo('Bash', { command: 'cmd /c start /b x' })).toBe(LEMBRETE_FUNDO)
    expect(lembreteFundo('Monitor', {})).toBe(LEMBRETE_FUNDO)
    expect(lembreteFundo('Agent', { prompt: 'x', run_in_background: true })).toBe(LEMBRETE_FUNDO)
    expect(lembreteFundo('Task', { run_in_background: true })).toBe(LEMBRETE_FUNDO)
  })
  it('não avisa no resto', () => {
    expect(lembreteFundo('Bash', { command: 'npm test' })).toBeNull()
    expect(lembreteFundo('Agent', { prompt: 'x' })).toBeNull()
    expect(lembreteFundo('Read', { run_in_background: true })).toBeNull()
    expect(lembreteFundo('Bash', null)).toBeNull()
    expect(lembreteFundo('Bash', { command: 'echo unnohup' })).toBeNull()
  })
})
