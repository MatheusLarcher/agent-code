/**
 * Modo serviço (plano-20261210-1031): o app fica sempre no ar — sobe sozinho com o
 * PC, volta se cair e tem prioridade. O que a tela sabe dele. Canais em
 * main/servico/canais.ts; a parte de cada sistema em main/servico/<sistema>.ts.
 */

/**
 * - `indisponivel`: este sistema (ou esta instalação) não tem o modo;
 * - `desligado` / `ligado`: o estado normal;
 * - `quebrado`: estava ligado, mas o vigia não está de pé (removido por fora, parado).
 */
export type ServicoSituacao = 'indisponivel' | 'desligado' | 'ligado' | 'quebrado'

export interface ServicoEstado {
  situacao: ServicoSituacao
  /** Em `indisponivel` e `quebrado`: o porquê, em português de leigo. */
  motivo?: string
  /** Windows pede a senha da conta para ligar; Linux não (só a do administrador, pelo sistema). */
  sistema?: 'windows' | 'linux'
  /** Aviso da checagem depois de reiniciar (Linux: o login automático não funcionou). */
  aviso?: string
}

export interface ServicoResultado {
  ok: boolean
  /** O usuário recusou a confirmação de administrador: não é erro, nada mudou. */
  cancelado?: boolean
  mensagem: string
  estado: ServicoEstado
}

export interface ServicoApi {
  /** `renovar`: confere o vigia agora (a tela de Configurações); sem ele, o último valor. */
  getServico(renovar?: boolean): Promise<ServicoEstado>
  /** A senha da conta vai direto ao vigia; o app não guarda. */
  ligarServico(senha: string): Promise<ServicoResultado>
  desligarServico(): Promise<ServicoResultado>
  /** "Sair" com o modo ligado: `desligar` desliga o modo antes de fechar. */
  sairDoApp(desligar: boolean): Promise<ServicoResultado | null>
  onServicoMudou(cb: (estado: ServicoEstado) => void): () => void
  /** O "Sair…" da bandeja: a tela mostra o aviso de que o vigia reabre o app. */
  onServicoSairPedido(cb: () => void): () => void
}

export const SERVICO_PADRAO: ServicoEstado = { situacao: 'indisponivel', motivo: 'Ainda carregando.' }

/** Tamanho máximo da senha aceita no canal (o Windows aceita até 256). */
export const SERVICO_SENHA_MAX = 256
