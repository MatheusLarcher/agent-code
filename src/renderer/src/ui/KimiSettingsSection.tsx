import { useState } from 'react'
import type { AppConfig, KimiConnectionResult } from '@shared/ipc'
import { RevealButton } from './RevealButton'
import { SalvoAviso, useCampoSalvo } from './settings/CampoSalvo'
import type { DeepPartial } from './settings/useSettingsConfig'

/** Configurações → Kimi: interruptor, chave do Kimi Code, Testar conexão e as
 *  instruções da organização para os modelos não Claude. Tudo grava na hora: o
 *  interruptor ao mudar, os textos ao sair do campo (só se mudaram). O teste que
 *  dá certo grava região, janela e modelos do plano e liga o Kimi. */
export function KimiSettingsSection({
  cfg,
  setCfg,
  patchConfig,
  loaded,
  testConnection = (key) => window.api.kimiTestConnection(key)
}: {
  cfg: AppConfig
  setCfg: (update: (c: AppConfig) => AppConfig) => void
  /** Grava só o campo alterado (o patchConfig das Configurações). */
  patchConfig: (patch: DeepPartial<AppConfig>) => Promise<void>
  loaded: boolean
  testConnection?: (apiKey: string) => Promise<KimiConnectionResult>
}): JSX.Element {
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<KimiConnectionResult | null>(null)

  // Chave nova = plano ainda não testado: o seletor só mostra o Kimi depois do teste.
  const chave = useCampoSalvo(cfg.kimi.apiKey, (apiKey) => {
    setCfg((c) => ({ ...c, kimi: { ...c.kimi, apiKey, models: [] } }))
    return patchConfig({ kimi: { apiKey, models: [] } })
  })
  // Sem `trim`: o texto vai ao modelo como foi escrito.
  const instrucoes = useCampoSalvo(
    cfg.externalOrgInstructions,
    (externalOrgInstructions) => {
      setCfg((c) => ({ ...c, externalOrgInstructions }))
      return patchConfig({ externalOrgInstructions })
    },
    (texto) => texto
  )

  const runTest = async (): Promise<void> => {
    setTesting(true)
    setResult(null)
    try {
      // Testa (e grava) a chave que está no campo, mesmo sem ter saído dele.
      const r = await testConnection(chave.confirmar())
      setResult(r)
      if (r.ok) {
        const plano = { enabled: true, region: r.region ?? cfg.kimi.region, contextWindow: r.contextWindow ?? cfg.kimi.contextWindow, models: r.models ?? [] }
        setCfg((c) => ({ ...c, kimi: { ...c.kimi, ...plano } }))
        await patchConfig({ kimi: plano })
      }
    } finally {
      setTesting(false)
    }
  }

  return (
    <section className="settings-section">
      <div className="settings-row">
        <label className="settings-toggle">
          <input
            type="checkbox"
            checked={cfg.kimi.enabled}
            disabled={!loaded}
            onChange={(e) => {
              const enabled = e.target.checked
              setCfg((c) => ({ ...c, kimi: { ...c.kimi, enabled } }))
              void patchConfig({ kimi: { enabled } })
            }}
          />
          <span>
            <strong>Kimi (assinatura Kimi Code)</strong>
            <span className="settings-desc">
              Adiciona o Kimi K3.1 Pro ao seletor de modelo, usando a cota da sua assinatura do Kimi Code. Os ajudantes
              do app continuam na sua conta Claude.
            </span>
          </span>
        </label>
      </div>

      <label className="settings-field">
        <span className="settings-field-label">
          Chave do Kimi Code <SalvoAviso salvo={chave.salvo} />
        </span>
        <div className="settings-key-row">
          <input
            className="settings-input"
            type={showKey ? 'text' : 'password'}
            value={chave.valor}
            placeholder="Cole a chave de kimi.ai/code/console → Chaves de API"
            autoComplete="off"
            spellCheck={false}
            disabled={!loaded}
            aria-label="Chave do Kimi Code"
            onChange={(e) => {
              setResult(null)
              chave.mudar(e.target.value)
            }}
            onBlur={chave.confirmar}
            onKeyDown={chave.aoTeclar}
          />
          <RevealButton shown={showKey} onToggle={() => setShowKey((v) => !v)} />
        </div>
        {cfg.kimi.enabled && !chave.valor.trim() && (
          <span className="settings-warn">Informe a chave para o Kimi aparecer no seletor.</span>
        )}
        <span className="settings-hint">
          <a href="https://www.kimi.ai/code/console" target="_blank" rel="noreferrer">
            Criar chave
          </a>{' '}
          no console do Kimi Code. A chave fica salva só neste computador.
        </span>
      </label>

      <div className="settings-row">
        <button
          className="btn ghost"
          type="button"
          onClick={() => void runTest()}
          disabled={!loaded || testing || !chave.valor.trim()}
        >
          {testing ? 'Testando…' : 'Testar conexão'}
        </button>
        {result && (
          <span className="settings-hint" role="status">
            {result.ok && <span className="settings-status-dot" aria-hidden="true" />}
            {result.message}
          </span>
        )}
      </div>

      <label className="settings-field">
        <span className="settings-field-label">
          Instruções da organização para modelos não Claude <SalvoAviso salvo={instrucoes.salvo} />
        </span>
        <textarea
          className="settings-input"
          rows={4}
          value={instrucoes.valor}
          disabled={!loaded}
          aria-label="Instruções da organização para modelos não Claude"
          placeholder="Ex.: Responda sempre em português. Nunca invente dados."
          onChange={(e) => instrucoes.mudar(e.target.value)}
          onBlur={instrucoes.confirmar}
        />
        <span className="settings-hint">
          Valem para Kimi, GPT, Ollama e DeepSeek, com a mesma prioridade das instruções da organização no Claude.
          Em branco, nada é enviado.
        </span>
      </label>
    </section>
  )
}
