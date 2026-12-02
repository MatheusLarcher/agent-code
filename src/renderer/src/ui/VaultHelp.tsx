import { useId, useState } from 'react'
import './vaultHelp.css'

/**
 * O "?" ao lado de "Cofre de chaves do agente": explica, em linguagem simples, o
 * que muda entre ligado e desligado. Passar o mouse mostra um resumo (HoverTip);
 * clicar abre a explicação completa logo abaixo. Fica dentro do <label> do
 * interruptor, então o clique é segurado aqui para não ligar/desligar o cofre.
 */
export function VaultHelpButton({ open, onToggle, panelId }: { open: boolean; onToggle: () => void; panelId: string }): JSX.Element {
  return (
    <button
      type="button"
      className={`vault-help-btn${open ? ' on' : ''}`}
      aria-label="O que muda ao ligar ou desligar o cofre"
      aria-expanded={open}
      aria-controls={panelId}
      data-tip={open ? 'Fechar explicação' : 'O que muda ao ligar ou desligar'}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onToggle()
      }}
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3" />
        <path d="M12 17h.01" />
      </svg>
    </button>
  )
}

export function VaultHelpPanel({ id }: { id: string }): JSX.Element {
  return (
    <div className="vault-help" id={id} role="region" aria-label="Como funciona o cofre">
      <div className="vault-help-col">
        <span className="vault-help-tag on">Ligado</span>
        <ul>
          <li>No começo de cada conversa nova, as senhas do cofre vão para o agente em texto puro. É assim que ele consegue usá-las (entrar num site, chamar um serviço).</li>
          <li>Por isso elas chegam à empresa do modelo de IA e ficam gravadas no histórico da conversa.</li>
          <li>Senha nova que o agente anota numa memória é guardada no cofre; a memória fica só com um marcador no lugar.</li>
        </ul>
      </div>
      <div className="vault-help-col">
        <span className="vault-help-tag">Desligado (padrão)</span>
        <ul>
          <li>Nenhuma senha sai do cofre: o agente não consegue ler nem usar.</li>
          <li>As senhas já guardadas continuam salvas e aparecem na lista abaixo.</li>
          <li>Senha nova que aparecer numa memória é tirada do texto, mas não é guardada.</li>
        </ul>
      </div>
      <p className="vault-help-foot">Desligar não apaga o que já foi enviado em conversas anteriores.</p>
    </div>
  )
}

/** Estado e id compartilhados entre o botão e o painel. */
export function useVaultHelp(): { open: boolean; toggle: () => void; panelId: string } {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  return { open, toggle: () => setOpen((v) => !v), panelId }
}
