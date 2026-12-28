import { useEffect, useState } from 'react'
import type { SuporteApi } from '@shared/suporteApi'
import type { SuporteAjustes, SuporteSessaoNaTela } from '@shared/suporteRemoto'

/** A `window.api` do suporte, ou null onde ela não existe (o app do celular não tem). */
export function suporteApi(): SuporteApi | null {
  const api = (window as unknown as { api?: Partial<SuporteApi> }).api
  return api && typeof api.getSuporteStatus === 'function' && typeof api.getSuporteAjustes === 'function' ? (api as SuporteApi) : null
}

export interface SuporteRemotoNaTela {
  /** null até a primeira resposta (e para sempre onde o suporte não existe). */
  ajustes: SuporteAjustes | null
  /** Uma por máquina, da mais antiga à mais nova, com o aviso das que acabaram. */
  sessoes: SuporteSessaoNaTela[]
  /** O estado de quando a tela abriu já chegou: daqui em diante, mudança é novidade. */
  pronto: boolean
}

/** Ajustes e sessões de suporte remoto, sempre em dia com o processo principal. */
export function useSuporteRemoto(): SuporteRemotoNaTela {
  const [ajustes, setAjustes] = useState<SuporteAjustes | null>(null)
  const [estado, setEstado] = useState<{ sessoes: SuporteSessaoNaTela[]; pronto: boolean }>({ sessoes: [], pronto: false })

  useEffect(() => {
    const api = suporteApi()
    if (!api) return
    let vivo = true
    void api
      .getSuporteAjustes()
      .then((a) => vivo && setAjustes(a))
      .catch(() => undefined)
    void api
      .getSuporteStatus()
      .then((sessoes) => vivo && setEstado({ sessoes, pronto: true }))
      .catch(() => vivo && setEstado((atual) => ({ ...atual, pronto: true })))
    const semAjustes = api.onSuporteAjustesMudou(setAjustes)
    const semStatus = api.onSuporteStatusMudou((sessoes) => setEstado((atual) => ({ ...atual, sessoes })))
    return () => {
      vivo = false
      semAjustes()
      semStatus()
    }
  }, [])

  return { ajustes, sessoes: estado.sessoes, pronto: estado.pronto }
}
