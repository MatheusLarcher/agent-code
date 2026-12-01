/**
 * Painel "Memórias" fixo no fundo da barra lateral: uma linha só com o passo atual da busca de
 * memórias (buscaAoVivo.ts). A cada passo novo a linha antiga sai para cima e a nova entra por baixo.
 */
import { useEffect, useRef, useState } from 'react'
import { useBuscaAtual } from './buscaAoVivo'

interface Linha {
  key: number
  conv?: string
  texto: string
}

const PARADO: Linha = { key: 0, texto: 'aguardando uma mensagem' }

export function PainelMemorias({ titulos }: { titulos: Map<string, string> }): JSX.Element {
  const atual = useBuscaAtual()
  const linha: Linha = atual ? { key: atual.id, conv: titulos.get(atual.convId), texto: atual.texto } : PARADO
  const anterior = useRef(linha)
  const [saindo, setSaindo] = useState<Linha | null>(null)
  useEffect(() => {
    if (anterior.current.key === linha.key) return
    setSaindo(anterior.current)
    anterior.current = linha
  }, [linha])

  const conteudo = (l: Linha): JSX.Element => (
    <>
      {l.conv && <span className="mem-passo-conv">{l.conv}</span>}
      <span className={l === PARADO ? 'mem-passo-texto parado' : 'mem-passo-texto'}>{l.texto}</span>
    </>
  )

  return (
    <section className="side-memorias">
      <div className="side-memorias-head">
        <span className="side-section-title">Memórias</span>
        {atual && <span className="side-memorias-ponto" aria-hidden="true" />}
      </div>
      <div className="side-memorias-linha" aria-live="polite">
        {saindo && (
          <div key={`s${saindo.key}`} className="mem-passo sai" aria-hidden="true" onAnimationEnd={() => setSaindo(null)}>
            {conteudo(saindo)}
          </div>
        )}
        <div key={linha.key} className="mem-passo entra">
          {conteudo(linha)}
        </div>
      </div>
    </section>
  )
}
