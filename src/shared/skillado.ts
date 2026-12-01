/** O evento do Skillado para a tela (o mesmo formato que o main publica). */
export interface EventoSkilladoTela {
  convId: string
  estado: 'pensando' | 'pronto' | 'erro'
  indicar: string[]
  /** A que o modelo carregaria. */
  carregar: string | null
  /** Foi mesmo junto do pedido (a trava deixou); false = só "teria carregado". */
  carregou: boolean
  motivo: string
  ms: number
}
