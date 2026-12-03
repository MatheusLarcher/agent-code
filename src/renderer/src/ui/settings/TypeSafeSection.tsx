import { useEffect, useRef, useState } from 'react'
import { CLAUDE_MODELS, OPENAI_MODELS } from '@shared/ipc'
import { IconSparkStar } from '../../components/Icons'
import { RevealButton } from '../RevealButton'
import { TypeSafePauseNote } from '../TypeSafePauseNote'
import { Avancado } from './Avancado'
import { SalvoAviso, useCampoSalvo } from './CampoSalvo'
import { useSettingsConfig } from './useSettingsConfig'

interface Props {
  /** As Configurações foram abertas para pedir o TypeSafe (o modo Automático precisa dele): rola até aqui e destaca. */
  destacar: boolean
  /** Há login do ChatGPT: os modelos GPT entram na lista do Automático (mesma condição do `autoStart` no main). */
  gptConectado: boolean
}

/** TypeSafe (aba Modelos e contas): interruptor, chave e os modelos que o modo Automático pode escolher. */
export function TypeSafeSection({ destacar, gptConectado }: Props): JSX.Element {
  const { cfg, setCfg, patchConfig, loaded } = useSettingsConfig()
  const [showKey, setShowKey] = useState(false)
  const sectionRef = useRef<HTMLElement>(null)
  const toggleRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!destacar || !loaded) return
    sectionRef.current?.scrollIntoView({ block: 'center' })
    toggleRef.current?.focus()
  }, [destacar, loaded])

  const chave = useCampoSalvo(cfg.typesafe.apiKey, (apiKey) => {
    setCfg((c) => ({ ...c, typesafe: { ...c.typesafe, apiKey } }))
    return patchConfig({ typesafe: { apiKey } })
  })

  const permitidos = cfg.typesafe.allowedAutoModels
  const autoModelOptions = gptConectado ? [...CLAUDE_MODELS, ...OPENAI_MODELS] : CLAUDE_MODELS
  /** Vazio continua significando "sem restrição": desmarcar todos não trava o
   *  modo Automático, só devolve o comportamento padrão. */
  const toggleAutoModel = (id: string): void => {
    const allowedAutoModels = permitidos.includes(id) ? permitidos.filter((m) => m !== id) : [...permitidos, id]
    setCfg((c) => ({ ...c, typesafe: { ...c.typesafe, allowedAutoModels } }))
    void patchConfig({ typesafe: { allowedAutoModels } })
  }

  return (
    <section
      ref={sectionRef}
      className={`settings-section settings-switch-section ${cfg.typesafe.enabled ? 'on' : ''} ${destacar ? 'settings-highlight' : ''}`}
    >
      <label className="settings-switch-row">
        <span className="settings-switch-text">
          <strong>
            <IconSparkStar size={15} /> TypeSafe
          </strong>
          <span className="settings-desc">
            Serviço externo (typesafe.ai) que toma as decisões pequenas do app em uma fração de segundo, como escolher
            o modelo no modo Automático. Precisa de chave própria e cobra por uso.
          </span>
          {destacar && !cfg.typesafe.enabled && (
            <span className="settings-warn">Ative o TypeSafe e informe a API key para usar o modo Automático.</span>
          )}
          <TypeSafePauseNote />
        </span>
        <input
          ref={toggleRef}
          className="switch-input"
          type="checkbox"
          checked={cfg.typesafe.enabled}
          onChange={(event) => {
            const on = event.target.checked
            setCfg((c) => ({ ...c, typesafe: { ...c.typesafe, enabled: on } }))
            void patchConfig({ typesafe: { enabled: on } })
          }}
        />
        <span className="switch-visual" aria-hidden="true" />
      </label>
      {cfg.typesafe.enabled && (
        <label className="settings-field">
          <span className="settings-field-label">
            API key do TypeSafe <SalvoAviso salvo={chave.salvo} />
          </span>
          <div className="settings-key-row">
            <input
              className="settings-input"
              type={showKey ? 'text' : 'password'}
              value={chave.valor}
              placeholder="Cole a key de typesafe.ai"
              autoComplete="off"
              spellCheck={false}
              disabled={!loaded}
              onChange={(e) => chave.mudar(e.target.value)}
              onBlur={chave.confirmar}
              onKeyDown={chave.aoTeclar}
            />
            <RevealButton shown={showKey} onToggle={() => setShowKey((v) => !v)} />
          </div>
          <span className="settings-hint">
            Gere em typesafe.ai. A chave fica salva só neste computador. Em branco, o app usa a chave{' '}
            <code>typesafe_api_key</code> guardada no cofre.
          </span>
        </label>
      )}
      {cfg.typesafe.enabled && (
        <Avancado
          titulo="Modelos do modo Automático"
          resumo={permitidos.length === 0 ? '(todos)' : `(${permitidos.length} selecionado${permitidos.length > 1 ? 's' : ''})`}
        >
          <span className="settings-hint">
            Sem nada marcado, o Automático pode escolher qualquer modelo da lista. Marque um ou mais para restringir a
            escolha a eles.
          </span>
          {autoModelOptions.map((m) => (
            <label key={m.id} className="settings-checkbox-row">
              <input type="checkbox" checked={permitidos.includes(m.id)} onChange={() => toggleAutoModel(m.id)} />
              <span>{m.label}</span>
            </label>
          ))}
        </Avancado>
      )}
    </section>
  )
}
