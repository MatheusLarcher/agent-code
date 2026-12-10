import { useEffect, useState } from 'react'
import { SERVICO_PADRAO, type ServicoApi, type ServicoEstado } from '@shared/servico'

/** A parte do modo serviço da `window.api`, ou null onde ela não existe (testes, celular). */
export function servicoApi(): ServicoApi | null {
  const api = (window as unknown as { api?: Partial<ServicoApi> }).api
  return api && typeof api.getServico === 'function' && typeof api.ligarServico === 'function' && typeof api.onServicoMudou === 'function'
    ? (api as ServicoApi)
    : null
}

/** O estado do modo serviço em dia com o main; `renovar` confere o vigia ao montar. `null` até a primeira resposta. */
export function useServico(renovar: boolean): [ServicoEstado | null, (e: ServicoEstado) => void] {
  const [estado, setEstado] = useState<ServicoEstado | null>(null)
  useEffect(() => {
    const api = servicoApi()
    if (!api) return
    let vivo = true
    void api
      .getServico(renovar)
      .then((e) => vivo && setEstado(e))
      .catch(() => vivo && setEstado(SERVICO_PADRAO))
    const sair = api.onServicoMudou((e) => vivo && setEstado(e))
    return () => {
      vivo = false
      sair()
    }
  }, [renovar])
  return [estado, setEstado]
}
