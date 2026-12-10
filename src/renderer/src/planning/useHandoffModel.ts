/**
 * O seletor de modelo e de esforço do "Enviar para implementação" (o mesmo do
 * chat). Começa no par do Agent Manager; enquanto o usuário não mexe, a escolha
 * é null e o envio é o de sempre (conversa nova com o Manager, a existente com o
 * dela). Mexeu: o par vale para a conversa nova e TROCA o da existente.
 */
import { useState } from 'react'
import { effortForModelChange, isEffortLevel } from '@shared/autoEffort'
import { DEFAULT_EFFORT, isAutoEffort, type PlanningConfig } from '@shared/ipc'
import type { ModelPickerProps } from '../components/ModelPicker'
import { effortLevelsFor } from '../effortOptions'
import type { HandoffModelChoice } from './HandoffTarget'
import { handoffModelFields } from './planningConversation'

/** O que o App entrega ao diálogo: a lista do chat e o par do Manager. */
export interface HandoffModelSource {
  /** A lista do seletor do chat (o Automático entra só quando vale). */
  models: { id: string; label: string }[]
  /** O par do Agent Manager agora: o ponto de partida. */
  manager: PlanningConfig
  /** O esforço Automático está disponível (TypeSafe pronto)? */
  effortAutoAvailable: boolean
}

export function useHandoffModel(
  source: HandoffModelSource | undefined,
  initial: HandoffModelChoice
): {
  choice: HandoffModelChoice
  /** null = sem o seletor (quem monta não passou a fonte). */
  picker: ModelPickerProps | null
  /** A frase da pergunta "mesma conversa ou nova" sobre o modelo dela. */
  targetNote: string
} {
  const [choice, setChoice] = useState<HandoffModelChoice>(initial)
  // O que o seletor mostra: a escolha, ou o par do Manager com o esforço recortado.
  const shown =
    choice ??
    (source ? { model: source.manager.model, effort: handoffModelFields(source.manager).effort ?? source.manager.effort } : null)
  const label = (id: string): string => source?.models.find((m) => m.id === id)?.label ?? id
  const targetNote = choice
    ? `Na mesma conversa, o modelo dela passa para ${label(choice.model)}, o escolhido neste envio.`
    : 'Na mesma conversa, ela continua no modelo dela.'
  if (!source || !shown) return { choice, picker: null, targetNote }
  return {
    choice,
    targetNote,
    picker: {
      models: source.models,
      model: shown.model,
      modelLocked: false,
      modelTip: 'Modelo da conversa de implementação',
      // Mesma regra do chat: o esforço continua (recortado ao teto do modelo novo).
      onModelChange: (model) => setChoice({ model, effort: effortForModelChange(model, shown.effort, DEFAULT_EFFORT) }),
      onModelLockedClick: () => undefined,
      effortLevels: effortLevelsFor(shown.model),
      effort: shown.effort,
      effortAutoAvailable: source.effortAutoAvailable,
      effortLocked: false,
      onEffortChange: (effort) => {
        if (isEffortLevel(effort) || isAutoEffort(effort)) setChoice({ model: shown.model, effort })
      }
    }
  }
}
