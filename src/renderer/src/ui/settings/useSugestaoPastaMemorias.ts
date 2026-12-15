import { useEffect } from 'react'
import { useUI } from '../UiProvider'

const DISPENSADA = 'agent-code:pasta-memorias-dispensada'

/**
 * Ao abrir o app: se a pasta das memórias está vazia (ou a escolhida sumiu), o
 * main procura outra pasta com memórias no computador e aqui perguntamos se o
 * usuário quer trocar. "Agora não" lembra a pasta para não perguntar de novo.
 */
export function useSugestaoPastaMemorias(): void {
  const { confirm, notify } = useUI()
  useEffect(() => {
    const api = window.api.pastaMemorias
    if (typeof api !== 'function') return
    let vivo = true
    // Espera o app terminar de gravar as memórias do banco na pasta antes de contar.
    const t = setTimeout(async () => {
      const r = await api('procurar').catch(() => null)
      if (!vivo || !r?.ok || !r.pasta || localStorage.getItem(DISPENSADA) === r.pasta) return
      const usar = await confirm({
        title: 'Achamos suas memórias',
        message: `${r.message} Ela fica em ${r.pasta}. Quer usar essa pasta? A troca vale ao reabrir o app.`,
        confirmLabel: 'Usar esta pasta',
        cancelLabel: 'Agora não'
      })
      if (!usar) {
        localStorage.setItem(DISPENSADA, r.pasta)
        return
      }
      const feito = await api('usar', r.pasta).catch(() => null)
      notify(feito?.ok ? 'sucesso' : 'erro', feito?.message || 'Não foi possível trocar a pasta. Tente em Configurações › Backup e dados.')
    }, 8000)
    return () => {
      vivo = false
      clearTimeout(t)
    }
  }, [confirm, notify])
}
