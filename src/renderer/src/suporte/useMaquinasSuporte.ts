import { useEffect, useState } from 'react'
import { SUPORTE_PRESENCA_INTERVALO_MS, type SuporteMaquina } from '@shared/suporteRemoto'
import { suporteApi } from './useSuporteRemoto'

export interface MaquinasNaTela {
  /** Histórico deste PC, mais recente primeiro. */
  maquinas: SuporteMaquina[]
  /** Códigos online agora (só das confiáveis); null = ainda não consultado. */
  online: ReadonlySet<string> | null
}

/**
 * O histórico de máquinas, sempre em dia com o main. A presença só é consultada com
 * `consultarPresenca` (o seletor aberto) e para quando ele fecha.
 */
export function useMaquinasSuporte(consultarPresenca: boolean): MaquinasNaTela {
  const [maquinas, setMaquinas] = useState<SuporteMaquina[]>([])
  const [online, setOnline] = useState<ReadonlySet<string> | null>(null)

  useEffect(() => {
    const api = suporteApi()
    if (!api?.getSuporteHistorico) return
    let vivo = true
    void api
      .getSuporteHistorico()
      .then((lista) => vivo && setMaquinas(lista))
      .catch(() => undefined)
    const parar = api.onSuporteHistoricoMudou((lista) => setMaquinas(lista))
    return () => {
      vivo = false
      parar()
    }
  }, [])

  const temConfiavel = maquinas.some((m) => m.confiavel)
  useEffect(() => {
    const api = suporteApi()
    if (!consultarPresenca || !temConfiavel || !api?.presencaSuporte) return
    let vivo = true
    const consultar = (): void => {
      api
        .presencaSuporte()
        .then((codigos) => vivo && setOnline(new Set(codigos)))
        .catch(() => vivo && setOnline(new Set()))
    }
    consultar()
    const timer = setInterval(consultar, SUPORTE_PRESENCA_INTERVALO_MS)
    return () => {
      vivo = false
      clearInterval(timer)
      setOnline(null)
    }
  }, [consultarPresenca, temConfiavel])

  return { maquinas, online }
}

const MINUTO = 60_000
const DIA = 24 * 60 * MINUTO

/** "agora", "há 5 min", "há 3 h", "ontem", "há 4 dias", "há 2 semanas", "há 3 meses". */
export function haQuanto(quando: number, agora: number = Date.now()): string {
  const passou = Math.max(0, agora - quando)
  if (passou < MINUTO) return 'agora'
  if (passou < 60 * MINUTO) return `há ${Math.floor(passou / MINUTO)} min`
  if (passou < DIA) return `há ${Math.floor(passou / (60 * MINUTO))} h`
  const dias = Math.floor(passou / DIA)
  if (dias === 1) return 'ontem'
  if (dias < 7) return `há ${dias} dias`
  if (dias < 30) {
    const semanas = Math.floor(dias / 7)
    return semanas === 1 ? 'há 1 semana' : `há ${semanas} semanas`
  }
  const meses = Math.floor(dias / 30)
  return meses === 1 ? 'há 1 mês' : `há ${meses} meses`
}
