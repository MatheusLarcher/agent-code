/**
 * Os erros do backup em arquivo. A mensagem é para a tela (português, sem
 * jargão); o `code` é para quem chama decidir o que fazer.
 */
export type BackupErrorCode =
  /** Sem PostgreSQL pronto: não há de onde tirar o dump. */
  | 'SEM_BANCO'
  /** Cancelado pelo `signal` (fechamento do app, troca, restauração). */
  | 'CANCELADO'
  /** Não é um zip, não é um backup do Agent Code, ou o manifesto não se lê. */
  | 'ARQUIVO_INVALIDO'
  /** `formatVersion` maior que o deste app. */
  | 'VERSAO_MAIS_NOVA'
  /** Caminho absoluto, com `..`, barra invertida, `\0`, link simbólico ou fora do destino. */
  | 'CAMINHO_INSEGURO'
  /** O conteúdo não bate com o manifesto (tamanho, sha256, arquivo a mais ou a menos). */
  | 'CONTEUDO_DIVERGENTE'
  /** Não deu para gravar na pasta do backup (sem espaço, sem permissão, pasta sumiu). */
  | 'GRAVACAO'

export class BackupError extends Error {
  constructor(
    readonly code: BackupErrorCode,
    message: string,
    options?: { cause?: unknown }
  ) {
    super(message, options)
    this.name = 'BackupError'
  }
}

export const cancelled = (cause?: unknown): BackupError => new BackupError('CANCELADO', 'Backup cancelado.', { cause })
