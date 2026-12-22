/** Aviso de modelos novos da Anthropic (processo principal ↔ tela). */

export const NOVOS_MODELOS_CHANNEL = 'modelos:novos'

export interface ModeloNovo {
  id: string
  /** Nome para mostrar (display_name da Anthropic). */
  nome: string
  /** Data de lançamento em ISO (created_at). */
  lancadoEm: string
}
