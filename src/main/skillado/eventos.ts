/** Os eventos do Skillado de todas as conversas, para a tela (index.ts repassa ao painel). */
import type { EventoSkillado } from './skillado'

const ouvintes = new Set<(e: EventoSkillado) => void>()

export function aoSkillado(cb: (e: EventoSkillado) => void): () => void {
  ouvintes.add(cb)
  return () => ouvintes.delete(cb)
}

export function publicarSkillado(e: EventoSkillado): void {
  for (const cb of ouvintes) {
    try {
      cb(e)
    } catch {
      // um ouvinte com defeito não derruba os outros nem o envio
    }
  }
}
