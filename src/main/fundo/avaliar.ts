import type { TrabalhoFundo } from './tipos'

/** O que dá para ver do trabalho agora (coletado em fatos.ts). */
export interface FatosFundo {
  pidVivo: boolean | null
  logExiste: boolean
  logMtimeMs: number | null
  /** Últimos ~4KB do log. */
  logFim: string
}

export type Situacao =
  | { tipo: 'rodando' }
  | { tipo: 'terminou' }
  | { tipo: 'parou'; motivo: string }
  | { tipo: 'travado'; motivo: string }
  | { tipo: 'incerto' }

function achouMarca(marca: string | null, texto: string): boolean {
  if (!marca || !texto) return false
  try {
    return new RegExp(marca, 'm').test(texto)
  } catch {
    return false
  }
}

/** Minutos desde a última escrita no log (null se não dá para saber). */
function minutosParado(f: FatosFundo, agoraMs: number): number | null {
  if (!f.logExiste || f.logMtimeMs === null) return null
  return (agoraMs - f.logMtimeMs) / 60_000
}

/**
 * Decide a situação de um trabalho a partir dos fatos. Puro.
 * Ordem: marca de fim no log → pid morto → log parado (sem pid) → log parado
 * com pid vivo → sem pid nem log → rodando.
 */
export function avaliar(t: TrabalhoFundo, f: FatosFundo, agoraMs: number): Situacao {
  if (achouMarca(t.marcaFim, f.logFim)) return { tipo: 'terminou' }
  if (t.pid !== null && f.pidVivo === false) return { tipo: 'parou', motivo: `o processo ${t.pid} não existe mais` }
  const parado = minutosParado(f, agoraMs)
  const passou = parado !== null && parado > t.paradoMin
  const minTxt = parado !== null ? Math.round(parado) : 0
  if (t.pid === null && t.log !== null && passou) {
    return { tipo: 'parou', motivo: `o log não muda há ${minTxt} min` }
  }
  if (t.pid !== null && f.pidVivo === true && passou) {
    return { tipo: 'travado', motivo: `o processo ${t.pid} segue vivo, mas o log não muda há ${minTxt} min` }
  }
  if (t.pid === null && t.log === null) return { tipo: 'incerto' }
  return { tipo: 'rodando' }
}
