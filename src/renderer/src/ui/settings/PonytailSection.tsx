import { useState, type Dispatch, type SetStateAction } from 'react'
import type { AppConfig } from '@shared/ipc'
import { IconZap } from '../../components/Icons'
import type { DeepPartial } from './useSettingsConfig'

interface Props {
  cfg: AppConfig
  setCfg: Dispatch<SetStateAction<AppConfig>>
  patchConfig: (patch: DeepPartial<AppConfig>) => Promise<void>
}

/**
 * Liga e desliga o Ponytail só nas conversas do Agent Code: a escolha fica na config do app e não grava no
 * `settings.json` do Claude Code do terminal. A INSTALAÇÃO, porém, é do CLI e vai para a pasta do usuário, que o
 * terminal também lê — desligar aqui não desliga lá. `ponytailLigado` ausente numa config antiga vale como ligado.
 */
export function PonytailSection({ cfg, setCfg, patchConfig }: Props): JSX.Element {
  const ligado = cfg.ponytailLigado !== false
  const [baixando, setBaixando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)

  const mudar = async (on: boolean): Promise<void> => {
    setAviso(null)
    setCfg((c) => ({ ...c, ponytailLigado: on }))
    try {
      await patchConfig({ ponytailLigado: on })
    } catch {
      setCfg((c) => ({ ...c, ponytailLigado: !on })) // o aviso de erro já saiu no patchConfig
      return
    }
    if (!on) return
    setBaixando(true)
    try {
      const { ok } = await window.api.ponytailInstalar()
      if (!ok) setAviso('Ligado, mas o Ponytail não baixou agora. Confira a internet; o app tenta de novo ao abrir.')
    } catch {
      setAviso('Ligado, mas o Ponytail não baixou agora. Confira a internet; o app tenta de novo ao abrir.')
    } finally {
      setBaixando(false)
    }
  }

  return (
    <section className="settings-section">
      <div className="settings-switch-text">
        <strong>
          <IconZap size={15} /> Ponytail
        </strong>
        <span className="settings-desc">Deixa o agente mais direto: respostas e código mais curtos, sem acrescentar o que ninguém pediu.</span>
      </div>
      <label className="settings-toggle">
        <input type="checkbox" checked={ligado} disabled={baixando} onChange={(event) => void mudar(event.target.checked)} />
        <span>
          <strong>Usar o Ponytail</strong>
          <span className="settings-desc">Vale só aqui no Agent Code e nas conversas novas. As que já estão abertas continuam como estão.</span>
        </span>
      </label>
      {baixando && (
        <span className="settings-desc" role="status">
          Baixando o Ponytail…
        </span>
      )}
      {aviso && (
        <span className="settings-desc" role="status">
          {aviso}
        </span>
      )}
    </section>
  )
}
