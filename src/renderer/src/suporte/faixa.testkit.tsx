// Ajudantes dos testes da faixa e do seletor do suporte remoto (window.api falsa).
import { vi } from 'vitest'
import { act, render } from '@testing-library/react'
import type { SuporteAjustes, SuporteMaquina, SuporteSessaoNaTela, SuporteStatus } from '@shared/suporteRemoto'
import { UiProvider } from '../ui/UiProvider'
import { SuporteRemotoFaixa } from './SuporteRemotoFaixa'

export const LIGADO: SuporteAjustes = { ativado: true, tecnico: 'Ana' }
export const SEM_SESSAO: SuporteStatus = { estado: 'desligado', convId: null }
const DIA = 86_400_000

export const RECEPCAO: SuporteMaquina = {
  codigo: '482917305',
  pc: 'RECEPCAO-01',
  apelido: 'Recepção — Dra. Ana',
  sistema: 'Windows 11',
  ultimaConexao: Date.now() - 2 * DIA,
  confiavel: true,
  recursos: ['tela', 'comandos', 'arquivos']
}
export const FINANCEIRO: SuporteMaquina = {
  codigo: '731004218',
  pc: 'FIN-NOTE',
  apelido: 'Financeiro',
  sistema: 'Windows 11',
  ultimaConexao: Date.now() - 8 * DIA,
  confiavel: true,
  recursos: ['tela']
}
export const JOAQUIM: SuporteMaquina = {
  codigo: '905377661',
  pc: 'DESKTOP-7Q2K',
  apelido: 'Seu Joaquim (casa)',
  sistema: 'Windows 10',
  ultimaConexao: Date.now() - 21 * DIA,
  confiavel: false,
  recursos: []
}

/** Um status solto vira a lista de uma sessão só (id "1"). */
const lista = (s: SuporteStatus | SuporteSessaoNaTela[]): SuporteSessaoNaTela[] => (Array.isArray(s) ? s : [{ ...s, id: '1' }])

export function instalarApi(ajustes: SuporteAjustes, status: SuporteStatus | SuporteSessaoNaTela[] = SEM_SESSAO, maquinas: SuporteMaquina[] = []) {
  let emitirStatus: (s: SuporteSessaoNaTela[]) => void = () => undefined
  let emitirAjustes: (a: SuporteAjustes) => void = () => undefined
  let emitirHistorico: (m: SuporteMaquina[]) => void = () => undefined
  const api = {
    getSuporteAjustes: vi.fn(async () => ajustes),
    getSuporteStatus: vi.fn(async () => lista(status)),
    onSuporteAjustesMudou: vi.fn((cb: (a: SuporteAjustes) => void) => {
      emitirAjustes = cb
      return () => undefined
    }),
    onSuporteStatusMudou: vi.fn((cb: (s: SuporteSessaoNaTela[]) => void) => {
      emitirStatus = cb
      return () => undefined
    }),
    conectarSuporte: vi.fn(async (): Promise<{ ok: boolean; mensagem?: string; avisado?: boolean }> => ({ ok: true })),
    desconectarSuporte: vi.fn(async () => true),
    getSuporteHistorico: vi.fn(async () => maquinas),
    onSuporteHistoricoMudou: vi.fn((cb: (m: SuporteMaquina[]) => void) => {
      emitirHistorico = cb
      return () => undefined
    }),
    presencaSuporte: vi.fn(async (): Promise<string[]> => []),
    renomearMaquinaSuporte: vi.fn(async (): Promise<{ ok: boolean; mensagem?: string }> => ({ ok: true })),
    removerMaquinaSuporte: vi.fn(async (): Promise<{ ok: boolean; mensagem?: string }> => ({ ok: true }))
  }
  ;(window as unknown as { api: unknown }).api = api
  return {
    api,
    status: (s: SuporteStatus | SuporteSessaoNaTela[]) => act(() => emitirStatus(lista(s))),
    ajustes: (a: SuporteAjustes) => act(() => emitirAjustes(a)),
    historico: (m: SuporteMaquina[]) => act(() => emitirHistorico(m))
  }
}

export const mostrar = (convId = 'conv-a') =>
  render(
    <UiProvider>
      <SuporteRemotoFaixa convId={convId} />
    </UiProvider>
  )

export const faixa = (): HTMLElement | null => document.querySelector('.suporte-faixa')
