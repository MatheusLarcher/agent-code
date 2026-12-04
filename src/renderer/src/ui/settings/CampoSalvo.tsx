import { useEffect, useState, type KeyboardEvent } from 'react'

export interface CampoSalvo {
  /** O que está escrito no campo agora (ainda não necessariamente gravado). */
  valor: string
  mudar: (valor: string) => void
  /** Grava se mudou; devolve o valor que ficou valendo. */
  confirmar: () => string
  /** Enter grava (para `<input>`; num `<textarea>` o Enter é quebra de linha). */
  aoTeclar: (event: KeyboardEvent<HTMLInputElement>) => void
  /** A última alteração deste campo foi gravada. */
  salvo: boolean
}

/**
 * Campo de texto das Configurações que grava ao sair do campo ou no Enter — nunca
 * a cada tecla (cada gravação de chave passa por cifra + banco) e nunca quando o
 * valor não mudou (não regrava um segredo à toa).
 *
 * `gravado` é o valor que está na config; `gravar` persiste o novo. O texto
 * digitado fica aqui dentro até ser confirmado.
 */
export function useCampoSalvo(
  gravado: string,
  gravar: (valor: string) => Promise<void> | void,
  limpar: (valor: string) => string = (valor) => valor.trim()
): CampoSalvo {
  const [valor, setValor] = useState(gravado)
  const [salvo, setSalvo] = useState(false)

  // A config chegou do banco (ou foi relida): o campo acompanha.
  useEffect(() => setValor(gravado), [gravado])

  const confirmar = (): string => {
    const novo = limpar(valor)
    if (novo !== valor) setValor(novo)
    if (novo === gravado) return novo
    Promise.resolve(gravar(novo)).then(
      () => setSalvo(true),
      () => undefined // quem grava já avisou a falha
    )
    return novo
  }

  return {
    valor,
    mudar: (next) => {
      setValor(next)
      setSalvo(false)
    },
    confirmar,
    aoTeclar: (event) => {
      if (event.key === 'Enter') confirmar()
    },
    salvo
  }
}

/** O "Salvo" discreto ao lado do campo. A região existe sempre, para o leitor de tela anunciar a mudança. */
export function SalvoAviso({ salvo }: { salvo: boolean }): JSX.Element {
  return (
    <span className="settings-saved" aria-live="polite">
      {salvo ? 'Salvo' : ''}
    </span>
  )
}
