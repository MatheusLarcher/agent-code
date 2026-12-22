import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  OPENAI_VOICE_OPTIONS,
  SPEECH_MODEL_SIZE_MB,
  VOICE_OPTIONS,
  VOICE_SPEEDS,
  voiceModelOf,
  type AppConfig,
  type SpeechStatus,
  type VoiceConfig,
  type VoiceEngine
} from '@shared/ipc'
import { RevealButton } from './RevealButton'
import { SalvoAviso, useCampoSalvo } from './settings/CampoSalvo'
import { VoiceComponentInstall } from './VoiceComponentInstall'
import { useUI } from './UiProvider'

const SAMPLE = 'Olá! Esta é a voz que vai ler as respostas do agente.'

const ENGINES: ReadonlyArray<{ id: VoiceEngine; title: string; desc: string }> = [
  { id: 'offline', title: 'Neste computador', desc: 'Grátis e sem internet. O texto não sai daqui.' },
  { id: 'openai', title: 'OpenAI, pela internet', desc: 'Cobrada por uso na sua conta OpenAI. O texto lido é enviado para eles.' }
]

interface Props {
  cfg: AppConfig
  setCfg: Dispatch<SetStateAction<AppConfig>>
  /** Grava só o campo alterado (o patchConfig das Configurações): vale na hora. */
  patchConfig: (patch: { voice: Partial<VoiceConfig> }) => Promise<void>
  loaded: boolean
}

/**
 * Aba Voz das Configurações. A leitura roda neste computador (Kokoro ou
 * Supertonic) ou, se o usuário escolher, na OpenAI com a chave dele; o ditado é
 * sempre local, no Parakeet TDT v3 (ONNX, GPU ou CPU). Cada modelo tem "Instalar" aqui; sem isso, é baixado no primeiro
 * uso, com o progresso na faixa acima do campo de mensagem.
 */
export function VoiceSettingsSection({ cfg, setCfg, patchConfig, loaded }: Props): JSX.Element {
  const { notify } = useUI()
  const [testing, setTesting] = useState(false)
  const [status, setStatus] = useState<SpeechStatus | null>(null)
  const [showKey, setShowKey] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const online = cfg.voice.engine === 'openai'
  const model = voiceModelOf(cfg.voice.voice)

  const save = (patch: Partial<VoiceConfig>): Promise<void> => {
    setCfg((c) => ({ ...c, voice: { ...c.voice, ...patch } }))
    return patchConfig({ voice: patch })
  }
  const key = useCampoSalvo(cfg.voice.openaiKey ?? '', (openaiKey) => save({ openaiKey }))

  useEffect(() => () => audioRef.current?.pause(), [])
  useEffect(() => {
    let alive = true
    void window.api
      ?.voiceStatus?.()
      .then((s) => alive && setStatus(s))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])
  const running = status?.label ? status : null

  // Toca uma frase com a voz e a velocidade escolhidas.
  const testVoice = async (): Promise<void> => {
    if (testing) {
      audioRef.current?.pause()
      audioRef.current = null
      setTesting(false)
      return
    }
    setTesting(true)
    try {
      const r = await window.api.speak(SAMPLE, {
        voice: cfg.voice.voice,
        speed: cfg.voice.speed,
        engine: cfg.voice.engine,
        openaiVoice: cfg.voice.openaiVoice
      })
      if (!r.ok || !r.audioBase64) {
        notify('erro', `Falha ao gerar áudio: ${r.error ?? 'erro'}`)
        setTesting(false)
        return
      }
      if (r.fallback) notify('aviso', `${r.fallback} Este teste tocou a voz offline.`)
      const audio = new Audio(`data:${r.mimeType ?? 'audio/wav'};base64,${r.audioBase64}`)
      audioRef.current = audio
      const done = (): void => {
        if (audioRef.current === audio) audioRef.current = null
        setTesting(false)
      }
      audio.onended = done
      audio.onerror = done
      audio.onpause = done
      await audio.play().catch(done)
    } catch (err) {
      notify('erro', `Falha ao gerar áudio: ${err instanceof Error ? err.message : String(err)}`)
      setTesting(false)
    }
  }

  return (
    <>
      <section className="settings-section">
        <span className="settings-field-label">Leitura em voz alta</span>
        <div className="settings-voice-engines" role="radiogroup" aria-label="Onde a voz é gerada">
          {ENGINES.map((e) => (
            <label key={e.id} className="settings-toggle">
              <input
                type="radio"
                name="voice-engine"
                checked={online === (e.id === 'openai')}
                disabled={!loaded}
                onChange={() => void save({ engine: e.id })}
              />
              <span>
                <strong>{e.title}</strong>
                <span className="settings-desc">{e.desc}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="settings-key-row settings-voice-row">
          <label className="settings-field settings-field-inline">
            <span className="settings-field-label">Voz</span>
            <select
              className="settings-input"
              value={online ? cfg.voice.openaiVoice : cfg.voice.voice}
              disabled={!loaded}
              onChange={(e) => {
                const id = e.target.value
                void save(online ? { openaiVoice: id as VoiceConfig['openaiVoice'] } : { voice: id as VoiceConfig['voice'] })
              }}
            >
              {online ? (
                OPENAI_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))
              ) : (
                <>
                  <optgroup label="Alta qualidade">
                    {VOICE_OPTIONS.filter((v) => v.model === 'supertonic').map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Padrão">
                    {VOICE_OPTIONS.filter((v) => v.model === 'tts').map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </optgroup>
                </>
              )}
            </select>
          </label>
          <label className="settings-field settings-field-inline">
            <span className="settings-field-label">Velocidade</span>
            <select
              className="settings-input"
              value={String(cfg.voice.speed)}
              disabled={!loaded}
              onChange={(e) => void save({ speed: Number(e.target.value) })}
            >
              {VOICE_SPEEDS.map((s) => (
                <option key={s.value} value={String(s.value)}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn" disabled={!loaded} onClick={() => void testVoice()}>
            {testing ? 'Parar' : 'Testar voz'}
          </button>
        </div>
        {online ? (
          <label className="settings-field">
            <span className="settings-field-label">
              Chave da OpenAI <SalvoAviso salvo={key.salvo} />
            </span>
            <div className="settings-key-row">
              <input
                className="settings-input"
                type={showKey ? 'text' : 'password'}
                value={key.valor}
                placeholder="Cole a chave que começa com sk-"
                autoComplete="off"
                spellCheck={false}
                disabled={!loaded}
                aria-label="Chave da OpenAI"
                onChange={(e) => key.mudar(e.target.value)}
                onBlur={key.confirmar}
                onKeyDown={key.aoTeclar}
              />
              <RevealButton shown={showKey} onToggle={() => setShowKey((v) => !v)} />
            </div>
            {!key.valor.trim() && <span className="settings-warn">Cole a chave para usar esta voz.</span>}
            <span className="settings-hint">
              <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">
                Gerar chave
              </a>{' '}
              em platform.openai.com. Ela fica salva só neste computador. A voz é gerada por IA. Se a OpenAI falhar, a voz
              offline lê no lugar, quando estiver instalada.
            </span>
          </label>
        ) : (
          <>
            <VoiceComponentInstall component={{ kind: model }} size={model === 'supertonic' ? '~380 MB' : '~330 MB'} />
            <span className="settings-hint">
              Instale aqui ou deixe para a primeira leitura no chat, que baixa a voz sozinha.
            </span>
          </>
        )}
      </section>

      {/* Onde a fala vira texto: um modelo só, o Parakeet, rodando aqui. */}
      <section className="settings-section">
        <div className="settings-field">
          <span className="settings-field-label">Transcrição do microfone</span>
          <span className="settings-hint" data-testid="speech-device">
            {running
              ? `Parakeet TDT v3 rodando em: ${running.label}${running.gpuError ? ` (GPU indisponível: ${running.gpuError})` : ''}.`
              : 'Parakeet TDT v3 (NVIDIA), 25 idiomas, português detectado sozinho. Tenta a GPU primeiro e cai para a CPU se ela não servir; aparece aqui depois do primeiro ditado.'}
          </span>
          <VoiceComponentInstall component={{ kind: 'stt' }} size={`~${SPEECH_MODEL_SIZE_MB} MB`} testable />
          <span className="settings-hint">
            Instale aqui ou deixe para a primeira vez que você falar, que baixa o modelo sozinha e mostra o
            progresso. O áudio nunca sai deste computador.
          </span>
        </div>
      </section>
    </>
  )
}
