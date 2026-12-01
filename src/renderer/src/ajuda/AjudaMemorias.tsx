/**
 * "Como funcionam as memórias" (pedido do usuário, 30/11): o memorista, o bibliotecário, a árvore de
 * decisão e a história do estudo, em linguagem simples (`memorias.md`, ao lado), e os estudos
 * completos lidos direto de `docs/orquestracao/` — atualizados junto com o código. O registro de
 * decisões e o checklist ficam de fora: citam pessoas e pastas pessoais, e o instalador é público.
 * Abre na aba Memórias e em Configurações › Memorista.
 */
import { useEffect, useState } from 'react'
import { Markdown } from '../components/Markdown'
import resumo from './memorias.md?raw'
import arquitetura from '../../../../docs/orquestracao/ARQUITETURA-BUSCA.md?raw'
import fimDeSemana from '../../../../docs/orquestracao/FIM-DE-SEMANA-2026-11-28-a-30.md?raw'
import './ajuda.css'

export const ABAS_AJUDA = [
  { id: 'resumo', nome: 'Como funciona', texto: resumo },
  { id: 'arquitetura', nome: 'Arquitetura completa', texto: arquitetura },
  { id: 'fim-de-semana', nome: 'Estudo de 28 a 30/11', texto: fimDeSemana }
] as const

export function AjudaMemorias({ className = 'btn ghost', rotulo = 'Como funcionam as memórias' }: { className?: string; rotulo?: string }): JSX.Element {
  const [aberta, setAberta] = useState(false)
  const [aba, setAba] = useState<(typeof ABAS_AJUDA)[number]['id']>('resumo')
  useEffect(() => {
    if (!aberta) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setAberta(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [aberta])
  const atual = ABAS_AJUDA.find((a) => a.id === aba) ?? ABAS_AJUDA[0]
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
            <div className="ajuda-abas" role="tablist">
              {ABAS_AJUDA.map((a) => (
                <button key={a.id} type="button" role="tab" aria-selected={a.id === aba} className={a.id === aba ? 'on' : undefined} onClick={() => setAba(a.id)}>
                  {a.nome}
                </button>
              ))}
            </div>
            <div className="ajuda-texto" role="tabpanel">
              <Markdown text={atual.texto} />
            </div>
          </div>
        </div>
      )}
    </>
  )
}
