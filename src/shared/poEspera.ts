/** A revisão dos cartões que esperam o usuário (main/po/esperaRevisao.ts), como a tela a recebe. */
export type SinalEspera = 'parado' | 'talvez-resolvido' | 'resolvido' | 'obsoleto'

export interface ItemEsperaRevisao {
  cardId: string
  titulo: string
  /** Há quantas horas o cartão espera. */
  horas: number
  sinal: SinalEspera
  /** A evidência ou o motivo, numa frase. */
  motivo: string
  /** O motivo veio da IA (e não só da conta). */
  ia?: boolean
}

export interface AvisoEspera {
  convId: string
  itens: ItemEsperaRevisao[]
}
