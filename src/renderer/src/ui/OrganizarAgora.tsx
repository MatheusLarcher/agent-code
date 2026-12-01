/**
 * "Organizar agora" (Configurações › Memorista, pedido do usuário, 30/11): uma passada do bibliotecário
 * na hora, sem esperar a próxima de hora em hora. O resultado sai num aviso, em linguagem simples.
 * Depois de cada atualização do app ele já roda sozinho (5 min depois de abrir).
 */
import { useState } from 'react'
import { useUI } from './UiProvider'
import { AjudaMemorias } from '../ajuda/AjudaMemorias'

export function OrganizarAgora({ desligado }: { desligado: boolean }): JSX.Element {
  const { notify } = useUI()
  const [rodando, setRodando] = useState(false)
  const organizar = async (): Promise<void> => {
    setRodando(true)
    try {
      const r = await window.api.bibliotecarioAgora!()
      notify(r.ok ? 'sucesso' : 'aviso', r.message)
    } catch {
      notify('erro', 'Não foi possível organizar as memórias agora. Tente de novo.')
    } finally {
      setRodando(false)
    }
  }
  return (
    <div className="settings-row">
      <span>
        <strong>Organizar agora</strong>
        <span className="settings-desc">
          Faz uma passada do bibliotecário na hora, sem esperar a próxima. Útil depois de muitas memórias novas. Pode
          levar alguns minutos com o acervo grande.
        </span>
      </span>
      <span className="organizar-botoes">
        <AjudaMemorias />
        <button type="button" className="btn ghost" disabled={desligado || rodando} title={desligado ? 'Ligue o bibliotecário acima para organizar.' : undefined} onClick={() => void organizar()}>
          {rodando ? 'Organizando…' : 'Organizar agora'}
        </button>
      </span>
    </div>
  )
}
