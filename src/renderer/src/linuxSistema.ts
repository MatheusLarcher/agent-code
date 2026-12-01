import { useEffect, useState } from 'react'
import { LINUX_SISTEMA_PADRAO, type LinuxSistemaApi, type LinuxSistemaEstado } from '@shared/linuxSistema'

/** A parte Linux da `window.api`, ou null onde ela não existe (testes, celular). */
export function linuxSistemaApi(): LinuxSistemaApi | null {
  const api = (window as unknown as { api?: Partial<LinuxSistemaApi> }).api
  return api && typeof api.getLinuxSistema === 'function' && typeof api.definirAdminSemSenha === 'function' && typeof api.onLinuxSistemaMudou === 'function'
    ? (api as LinuxSistemaApi)
    : null
}

/**
 * O estado do sistema Linux sempre em dia com o processo principal. `renovar`
 * relê o polkit ao montar (a tela de Configurações mostra o estado REAL); a faixa
 * do chat usa o último valor lido. `null` até a primeira resposta.
 */
export function useLinuxSistema(renovar: boolean, ativo: boolean): [LinuxSistemaEstado | null, (e: LinuxSistemaEstado) => void] {
  const [estado, setEstado] = useState<LinuxSistemaEstado | null>(null)
  useEffect(() => {
    const api = ativo ? linuxSistemaApi() : null
    if (!api) return
    let vivo = true
    void api
      .getLinuxSistema(renovar)
      .then((e) => vivo && setEstado(e))
      .catch(() => vivo && setEstado(LINUX_SISTEMA_PADRAO))
    const sair = api.onLinuxSistemaMudou((e) => vivo && setEstado(e))
    return () => {
      vivo = false
      sair()
    }
  }, [renovar, ativo])
  return [estado, setEstado]
}
