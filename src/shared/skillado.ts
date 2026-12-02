/** Um passo do processo de escolha das skills (para a tela, como a árvore das memórias). */
export interface PassoSkillado {
  etapa: 'historico' | 'conta' | 'modelo' | 'trava' | 'resultado'
  /** Milissegundos desde o início da decisão. */
  ms: number
  texto: string
  /** As skills do passo; `nota` = em quantos pedidos parecidos ela apareceu (histórico). */
  skills?: Array<{ nome: string; nota?: number }>
}

/** O evento do Skillado para a tela (o mesmo formato que o main publica). */
export interface EventoSkilladoTela {
  convId: string
  estado: 'pensando' | 'pronto' | 'erro'
  /** As recomendadas: dica ao agente, que pode ou não abri-las. */
  indicar: string[]
  /** A que o modelo carregaria. */
  carregar: string | null
  /** Foi mesmo junto do pedido (a trava deixou); false = só "teria carregado". */
  carregou: boolean
  /** As que o usuário ligou no painel: vão inteiras na próxima mensagem. */
  fixadas: string[]
  /** As que já estão na conversa (carregadas ou abertas pelo agente). */
  naConversa: string[]
  motivo: string
  ms: number
  passos: PassoSkillado[]
}
