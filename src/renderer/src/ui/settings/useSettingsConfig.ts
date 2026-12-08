import { createContext, useCallback, useContext, useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { DEFAULT_CONFIG, type AppConfig } from '@shared/ipc'
import { ipcErrorMessage } from '../../ipcError'

export type DeepPartial<T> = {
  [K in keyof T]?: NonNullable<T[K]> extends readonly unknown[]
    ? T[K]
    : NonNullable<T[K]> extends object
      ? DeepPartial<NonNullable<T[K]>>
      : T[K]
}

/** O que cada aba das Configurações recebe: a config da tela e como gravar. */
export interface SettingsConfig {
  cfg: AppConfig
  setCfg: Dispatch<SetStateAction<AppConfig>>
  /** Grava SÓ o campo alterado; o main faz o merge profundo (`mergeAppConfig`).
   *  Mandar o grupo inteiro levava junto a `apiKey` do estado da tela — vazia se
   *  a leitura falhou — e apagava a real no banco. Sem config lida, não grava. */
  patchConfig: (patch: DeepPartial<AppConfig>) => Promise<void>
  /** A leitura terminou (com ou sem erro). */
  loaded: boolean
  /** A config foi lida: só então a tela pode gravar. */
  ready: boolean
  /** Relê a config do banco (ex.: depois de trocar a pasta de dados). */
  reload: () => Promise<void>
}

export interface SettingsConfigState extends SettingsConfig {
  /** Falha ao ler a config: a tela NÃO cai nos padrões editáveis — qualquer
   *  gravação a partir deles sobrescreveria a config real. */
  loadError: string | null
}

export const SettingsConfigContext = createContext<SettingsConfig | null>(null)

/** A config das Configurações, para as abas (dentro do SettingsModal). */
export function useSettingsConfig(): SettingsConfig {
  const value = useContext(SettingsConfigContext)
  if (!value) throw new Error('useSettingsConfig deve ser usado dentro das Configurações')
  return value
}

/**
 * Lê a config ao abrir as Configurações e devolve o estado da tela. Só o
 * SettingsModal chama; as abas leem pelo `useSettingsConfig`.
 * `aoFalharGravacao` recebe a mensagem quando uma gravação não dá certo.
 */
export function useSettingsConfigState(aoFalharGravacao: (mensagem: string) => void): SettingsConfigState {
  const [cfg, setCfg] = useState<AppConfig>(DEFAULT_CONFIG)
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const ready = loaded && !loadError

  const reload = useCallback(async (): Promise<void> => {
    try {
      const c = await window.api.getConfig()
      // Cai nos defaults por campo ausente: uma config antiga/parcial vinda do
      // banco (ex.: sem o grupo `memorista`) não pode derrubar a aba inteira.
      setCfg({ ...DEFAULT_CONFIG, ...c })
      setLoadError(null)
    } catch (error) {
      setLoadError(ipcErrorMessage(error, 'Não foi possível ler as configurações.'))
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  // O cast só existe porque o tipo do preload é `Partial` raso.
  const patchConfig = (patch: DeepPartial<AppConfig>): Promise<void> => {
    if (!ready) return Promise.resolve()
    return window.api.setConfig(patch as Partial<AppConfig>).catch((error: unknown) => {
      aoFalharGravacao(`Não foi possível salvar: ${ipcErrorMessage(error, 'erro desconhecido')}. Tente de novo.`)
      throw error
    })
  }

  return { cfg, setCfg, patchConfig, loaded, ready, reload, loadError }
}
