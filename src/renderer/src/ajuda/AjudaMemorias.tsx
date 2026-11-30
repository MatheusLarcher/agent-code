/**
 * "Como funcionam as memórias" (pedido do Erick, 30/11): o memorista, o bibliotecário, a árvore de
 * decisão e a história do estudo, em linguagem simples. O texto mora em `memorias.md`, ao lado,
 * para ser atualizado junto com o código. Abre na aba Memórias e em Configurações › Memorista.
 */
import { useEffect, useState } from 'react'
import { Markdown } from '../components/Markdown'
import texto from './memorias.md?raw'
import './ajuda.css'

export function AjudaMemorias({ className = 'btn ghost', rotulo = 'Como funcionam as memórias' }: { className?: string; rotulo?: string }): JSX.Element {
  const [aberta, setAberta] = useState(false)
  useEffect(() => {
    if (!aberta) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setAberta(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [aberta])
  return (
    <>
      <button type="button" className={className} onClick={() => setAberta(true)}>
        {rotulo}
      </button>
      {aberta && (
        <div className="ajuda-fundo" onClick={() => setAberta(false)}>
          <div className="ajuda-janela" role="dialog" aria-modal="true" aria-label="Como funcionam as memórias" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="ajuda-fechar" aria-label="Fechar" onClick={() => setAberta(false)}>
              ✕
            </button>
            <div className="ajuda-texto">
              <Markdown text={texto} />
            </div>
          </div>
        </div>
      )}
    </>
  )
}
