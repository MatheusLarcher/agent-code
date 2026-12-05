import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useUI } from './UiProvider'
import { AppUpdateStatus } from './AppUpdateStatus'
import { SettingsConfigContext, useSettingsConfigState, type SettingsConfig } from './settings/useSettingsConfig'
import { PermissoesTab } from './settings/PermissoesTab'
import { AssistentesTab } from './settings/AssistentesTab'
import { SistemaTab } from './settings/SistemaTab'
import { ModelosTab } from './settings/ModelosTab'
import { SkillsTab } from './settings/SkillsTab'
import { VozTab } from './settings/VozTab'
import { AndroidTab } from './settings/AndroidTab'
import { DadosTab } from './settings/DadosTab'
import {
  IconDatabase,
  IconKey,
  IconMic,
  IconMoon,
  IconSettings,
  IconSmartphone,
  IconSparkStar,
  IconUnlock,
  IconUsers
} from '../components/Icons'

export type SettingsTab = 'permissoes' | 'assistentes' | 'sistema' | 'modelos' | 'skills' | 'voz' | 'android' | 'dados'

interface Props {
  onClose: () => void
  /** Abre já numa seção: o TypeSafe ou as contas (os dois em Modelos e contas), ou uma aba. Sem isto, Permissões. */
  focus?: 'typesafe' | 'accounts' | SettingsTab | null
  /** "Permitir tudo" — vale na hora, em todas as conversas. */
  skipPerms: boolean
  onToggleSkipPerms: (on: boolean) => void
  windowsControlEnabled: boolean
  onToggleWindowsControl: (on: boolean) => void
}

const TABS: { id: SettingsTab; label: string; hint: string; icon: JSX.Element }[] = [
  { id: 'permissoes', label: 'Permissões', hint: 'O que o agente pode fazer', icon: <IconUnlock size={16} /> },
  { id: 'assistentes', label: 'Assistentes', hint: 'Vigia, Memorista, PO e Scrum', icon: <IconUsers size={16} /> },
  { id: 'sistema', label: 'Sistema', hint: 'Manter o PC acordado', icon: <IconMoon size={16} /> },
  { id: 'modelos', label: 'Modelos e contas', hint: 'Claude, GPT, Ollama, DeepSeek, Kimi', icon: <IconKey size={16} /> },
  { id: 'skills', label: 'Skills', hint: 'Por categoria', icon: <IconSparkStar size={16} /> },
  { id: 'voz', label: 'Voz', hint: 'Ditado e leitura', icon: <IconMic size={16} /> },
  { id: 'android', label: 'Android', hint: 'SDK e emulador', icon: <IconSmartphone size={16} /> },
  { id: 'dados', label: 'Backup e dados', hint: 'Backup, cofre e banco', icon: <IconDatabase size={16} /> }
]

const abaInicial = (focus: Props['focus']): SettingsTab =>
  focus === 'typesafe' || focus === 'accounts' ? 'modelos' : (focus ?? 'permissoes')

const tabId = (id: SettingsTab): string => `settings-tab-${id}`

/**
 * Configurações do app: a casca (abas, leitura da config e Fechar). Cada aba mora
 * num arquivo de `settings/`. Não há botão Salvar: interruptores e seletores
 * gravam ao mudar, e os campos de texto ao sair do campo.
 */
export function SettingsModal({
  onClose,
  focus,
  skipPerms,
  onToggleSkipPerms,
  windowsControlEnabled,
  onToggleWindowsControl
}: Props): JSX.Element {
  const { notify } = useUI()
  const [tab, setTab] = useState<SettingsTab>(() => abaInicial(focus))
  const [appVersion, setAppVersion] = useState('')
  const { loadError, ...lido } = useSettingsConfigState((mensagem) => notify('erro', mensagem))
  // Sem botão Salvar, o lembrete de reconectar sai uma vez só, ao fechar.
  const mudou = useRef(false)
  const config: SettingsConfig = {
    ...lido,
    patchConfig: (patch) =>
      lido.patchConfig(patch).then(() => {
        if (lido.ready) mudou.current = true
      })
  }
  const fechar = useCallback((): void => {
    if (mudou.current) notify('sucesso', 'Configurações salvas. Reconecte a conversa para aplicar.')
    onClose()
  }, [notify, onClose])

  useEffect(() => {
    void window.api.getAppVersion().then(setAppVersion)
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key === 'Escape') fechar()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fechar])

  /** Setas, Home e End andam pelas abas (lista vertical), levando o foco junto. */
  const onNavKey = (event: KeyboardEvent<HTMLElement>): void => {
    const atual = TABS.findIndex((t) => t.id === tab)
    const destino =
      event.key === 'ArrowDown'
        ? (atual + 1) % TABS.length
        : event.key === 'ArrowUp'
          ? (atual - 1 + TABS.length) % TABS.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? TABS.length - 1
              : -1
    if (destino < 0) return
    event.preventDefault()
    const next = TABS[destino].id
    setTab(next)
    document.getElementById(tabId(next))?.focus()
  }

  const current = TABS.find((t) => t.id === tab) ?? TABS[0]

  return (
    <div className="modal-overlay" onClick={fechar}>
      <div className="modal-card settings-modal" role="dialog" aria-modal="true" aria-label="Configurações" onClick={(e) => e.stopPropagation()}>
        <h3 className="modal-title settings-title">
          <IconSettings size={17} />
          Configurações
        </h3>

        <div className="settings-layout">
          <nav
            className="settings-nav"
            role="tablist"
            aria-orientation="vertical"
            aria-label="Seções das configurações"
            onKeyDown={onNavKey}
          >
            {TABS.map((t) => (
              <button
                key={t.id}
                id={tabId(t.id)}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                aria-controls="settings-panel"
                tabIndex={tab === t.id ? 0 : -1}
                className={`settings-nav-item${tab === t.id ? ' on' : ''}`}
                onClick={() => setTab(t.id)}
              >
                <span className="settings-nav-icon">{t.icon}</span>
                <span className="settings-nav-text">
                  <span className="settings-nav-label">{t.label}</span>
                  <span className="settings-nav-hint">{t.hint}</span>
                </span>
              </button>
            ))}
          </nav>

          <div className="settings-scroll" id="settings-panel" role="tabpanel" aria-labelledby={tabId(tab)} key={tab}>
            <header className="settings-pane-head">
              <h4>{current.label}</h4>
              <span>{current.hint}</span>
            </header>

            {loadError && (
              <section className="settings-section settings-load-error" role="alert">
                <span className="settings-warn">
                  Não foi possível ler as configurações: {loadError}. Nada pode ser alterado até a leitura dar
                  certo.
                </span>
                <button className="btn ghost" type="button" onClick={() => void lido.reload()}>
                  Tentar de novo
                </button>
              </section>
            )}

            <SettingsConfigContext.Provider value={config}>
              {tab === 'permissoes' && (
                <PermissoesTab
                  skipPerms={skipPerms}
                  onToggleSkipPerms={onToggleSkipPerms}
                  windowsControlEnabled={windowsControlEnabled}
                  onToggleWindowsControl={onToggleWindowsControl}
                />
              )}
              {tab === 'assistentes' && <AssistentesTab />}
              {tab === 'sistema' && <SistemaTab />}
              {tab === 'modelos' && <ModelosTab focus={focus === 'typesafe' || focus === 'accounts' ? focus : null} />}
              {tab === 'skills' && <SkillsTab />}
              {tab === 'voz' && <VozTab />}
              {tab === 'android' && <AndroidTab />}
              {tab === 'dados' && <DadosTab />}
            </SettingsConfigContext.Provider>
          </div>
        </div>

        {/* Versão e atualização na barra de baixo (larga): na coluna das abas, de 200 px, cortavam. */}
        <div className="modal-actions settings-actions">
          {appVersion && <AppUpdateStatus appVersion={appVersion} />}
          <button className="btn primary" type="button" onClick={fechar}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  )
}
