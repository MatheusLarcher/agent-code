import { useEffect, useState } from 'react'
import { DEFAULT_CONFIG, modelSupportsFastMode, type AppConfig } from '@shared/ipc'

/**
 * A opção como o diálogo a abre: null sem "Leitura guiada" (o envio é o de antes,
 * sem fast mode); com ela, disponível só se o modelo do Manager tiver fast mode,
 * e ligada pelo padrão do projeto. O envio pelo celular (sem a opção na tela) usa esta.
 */
export function handoffFastModeChoice(
  config: Pick<Partial<AppConfig>, 'handoff' | 'planning'> | null | undefined,
  projectDefault: boolean
): { available: boolean; on: boolean } | null {
  const leituraGuiada = config?.handoff?.leituraGuiada ?? DEFAULT_CONFIG.handoff.leituraGuiada
  if (!leituraGuiada) return null
  const available = modelSupportsFastMode(config?.planning?.model ?? DEFAULT_CONFIG.planning.model)
  return { available, on: available && projectDefault }
}

/** A opção de Fast mode do envio para implementação, como o passo 3 a mostra. */
export interface HandoffFastModeOption {
  on: boolean
  /** O modelo da implementação (o escolhido no envio, ou o do Manager) tem fast mode? */
  available: boolean
  onChange: (on: boolean) => void
}

/**
 * O Fast mode no envio, que só existe com "Leitura guiada" ligada (lida ao abrir
 * o diálogo; config ilegível = o padrão, desligada). Começa com `projectDefault`
 * (a escolha das conversas do projeto, inheritedFastMode) e o usuário troca na
 * hora; modelo sem fast mode deixa a opção travada e desmarcada. `model` = o do
 * seletor do envio; ausente, vale o do Manager.
 *
 * `option` null = sem a opção: o envio é o de antes dela (sem o 4º argumento).
 */
export function useHandoffFastMode(
  projectDefault: boolean,
  model?: string
): {
  option: HandoffFastModeOption | null
  sendOptions: { fastMode: boolean } | undefined
} {
  // `wanted`: a escolha do usuário, guardada mesmo com um modelo sem fast mode.
  const [state, setState] = useState<{ managerModel: string; wanted: boolean } | null>(null)

  useEffect(() => {
    let alive = true
    void Promise.resolve()
      .then(() => window.api?.getConfig?.())
      .then((config) => {
        const choice = handoffFastModeChoice(config, projectDefault)
        const managerModel = config?.planning?.model ?? DEFAULT_CONFIG.planning.model
        if (alive && choice) setState({ managerModel, wanted: projectDefault })
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
    // Lido uma vez por abertura: a escolha do usuário não volta ao padrão sozinha.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!state) return { option: null, sendOptions: undefined }
  const available = modelSupportsFastMode(model ?? state.managerModel)
  return {
    option: { available, on: available && state.wanted, onChange: (on) => setState((s) => (s ? { ...s, wanted: on } : s)) },
    sendOptions: { fastMode: available && state.wanted }
  }
}
