import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { DEFAULT_CONFIG, type AppConfig } from '@shared/ipc'
import { capacidadesDoSistema } from '@shared/platform'
import { usePlanningModel } from '../planning/usePlanningModel'
import { SettingsModal } from './SettingsModal'
import { UiProvider } from './UiProvider'

// O jsdom não implementa: a seção do TypeSafe rola até ela quando é o motivo da abertura.
window.HTMLElement.prototype.scrollIntoView = vi.fn()

function stubApi(config: AppConfig): Record<string, ReturnType<typeof vi.fn>> {
  const api = {
    getConfig: vi.fn(async (): Promise<AppConfig> => config),
    setConfig: vi.fn(async () => {}),
    getCacheInfo: vi.fn(async () => ({ dir: 'C:/dados', dbPath: 'C:/dados/app.db' })),
    getAppVersion: vi.fn(async () => '0.0.0'),
    getUpdateState: vi.fn(async () => ({ phase: 'ocioso', version: null, percent: null, checkedAt: null, error: null, canInstallNow: false, blockedBy: null })),
    onUpdateStateChanged: vi.fn(() => () => {}),
    updateCheckNow: vi.fn(async () => ({ phase: 'verificando', version: null, percent: null, checkedAt: null, error: null, canInstallNow: false, blockedBy: null })),
    updateInstallNow: vi.fn(async () => ({ ok: true })),
    updateScheduleWhenIdle: vi.fn(async () => ({ phase: 'agendada', version: null, percent: null, checkedAt: null, error: null, canInstallNow: false, blockedBy: null })),
    updateCancelSchedule: vi.fn(async () => ({ phase: 'pronta', version: null, percent: null, checkedAt: null, error: null, canInstallNow: true, blockedBy: null })),
    getChromeBridgeStatus: vi.fn(async () => ({
      listening: false,
      port: null,
      connected: false,
      extensionVersion: null,
      userAgent: null
    })),
    onChromeControlChanged: vi.fn(() => () => {}),
    onChromeBridgeStatusChanged: vi.fn(() => () => {}),
    codexStatus: vi.fn(async () => ({ connected: false })),
    voiceComponentStatus: vi.fn(async () => ({ installed: true, installing: false })),
    onSpeechSetupProgress: vi.fn(() => () => {})
  }
  ;(window as unknown as { api: unknown }).api = api
  return api as unknown as Record<string, ReturnType<typeof vi.fn>>
}

type Focus = Parameters<typeof SettingsModal>[0]['focus']

const view = async (focus?: Focus, onClose: () => void = () => undefined): Promise<void> => {
  await act(async () => {
    render(
      <UiProvider>
        <SettingsModal
          onClose={onClose}
          focus={focus}
          skipPerms={false}
          onToggleSkipPerms={() => undefined}
          windowsControlEnabled={false}
          onToggleWindowsControl={() => undefined}
        />
      </UiProvider>
    )
  })
}

/** Abre as Configurações já numa aba e espera a config ser lida. */
const viewTab = async (tab: Focus): Promise<void> => {
  await view(tab)
  await waitFor(() => expect(screen.getByRole('tabpanel').querySelector('fieldset:disabled')).toBeNull())
}

const abaAtual = (): string => screen.getByRole('tab', { selected: true }).querySelector('.settings-nav-label')!.textContent ?? ''
const secao = (titulo: string | RegExp): HTMLElement => screen.getByText(titulo, { selector: 'strong' }).closest('section')!
const typeSafeToggle = (): HTMLInputElement => secao('TypeSafe').querySelector<HTMLInputElement>('input.switch-input')!

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Configurações: abas', () => {
  it('são oito, nesta ordem, e abre em Permissões', async () => {
    stubApi({ ...DEFAULT_CONFIG })
    await view()
    expect(screen.getAllByRole('tab').map((t) => t.querySelector('.settings-nav-label')!.textContent)).toEqual([
      'Permissões',
      'Assistentes',
      'Sistema',
      'Modelos e contas',
      'Skills',
      'Voz',
      'Android',
      'Backup e dados'
    ])
    expect(abaAtual()).toBe('Permissões')
    expect(screen.getByText(/Permitir tudo/)).toBeTruthy()
  })

  it('focus "typesafe" abre Modelos e contas com o TypeSafe destacado; "accounts" também abre Modelos e contas', async () => {
    stubApi({ ...DEFAULT_CONFIG })
    await viewTab('typesafe')
    expect(abaAtual()).toBe('Modelos e contas')
    expect(secao('TypeSafe').className).toContain('settings-highlight')
    expect(screen.getByText(/Ative o TypeSafe e informe a API key/)).toBeTruthy()
    cleanup()
    stubApi({ ...DEFAULT_CONFIG })
    await view('accounts')
    expect(abaAtual()).toBe('Modelos e contas')
  })

  it('não há Salvar nem Cancelar: só Fechar', async () => {
    stubApi({ ...DEFAULT_CONFIG })
    const onClose = vi.fn()
    await view(undefined, onClose)
    expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('setas andam pelas abas com o teclado', async () => {
    stubApi({ ...DEFAULT_CONFIG })
    await view()
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowDown' })
    expect(abaAtual()).toBe('Assistentes')
    expect(document.activeElement).toBe(screen.getByRole('tab', { selected: true }))
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowDown' })
    expect(abaAtual()).toBe('Sistema')
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'Home' })
    expect(abaAtual()).toBe('Permissões')
  })

  it('o modelo do Agent Manager saiu daqui — é trocado no próprio chat de planejamento', async () => {
    stubApi({ ...DEFAULT_CONFIG })
    await view()
    await waitFor(() => expect(screen.getAllByRole('button').length).toBeGreaterThan(0))
    expect(screen.queryByLabelText('Modelo do Agent Manager')).toBeNull()
    expect(screen.queryByLabelText('Esforço do Agent Manager')).toBeNull()
  })
})

// Incidente: com o banco offline a leitura falhava, a tela liberava os padrões
// (keys vazias) e cada interruptor mandava o grupo inteiro — apagando a key real.
describe('Configurações: leitura que falha e gravação só do campo alterado', () => {
  it('getConfig rejeita: aviso + Tentar de novo, controles travados, nada é gravado; retry habilita', async () => {
    const config = { ...DEFAULT_CONFIG, typesafe: { ...DEFAULT_CONFIG.typesafe, apiKey: 'ts-real' } }
    const api = stubApi(config)
    // Toda leitura falha (a seção do Chrome também lê a config) até o banco voltar.
    api.getConfig.mockRejectedValue(new Error('Storage autoritativo offline.'))
    await view('typesafe')

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Storage autoritativo offline.')
    expect(typeSafeToggle().matches(':disabled')).toBe(true)
    fireEvent.click(typeSafeToggle())
    expect(api.setConfig).not.toHaveBeenCalled()

    api.getConfig.mockResolvedValue(config)
    await act(async () => {
      fireEvent.click(screen.getByText('Tentar de novo'))
    })
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(typeSafeToggle().matches(':disabled')).toBe(false)
  })

  it('o interruptor do TypeSafe grava só {typesafe:{enabled}}, sem a apiKey', async () => {
    const api = stubApi({ ...DEFAULT_CONFIG, typesafe: { ...DEFAULT_CONFIG.typesafe, apiKey: 'ts-real' } })
    await viewTab('modelos')

    fireEvent.click(typeSafeToggle())
    expect(api.setConfig).toHaveBeenLastCalledWith({ typesafe: { enabled: true } })
  })

  it('a key do TypeSafe grava só {typesafe:{apiKey}} ao sair do campo, e não regrava sem mudança', async () => {
    const api = stubApi({ ...DEFAULT_CONFIG, typesafe: { ...DEFAULT_CONFIG.typesafe, enabled: true, apiKey: 'ts-real' } })
    await viewTab('modelos')
    const input = screen.getByPlaceholderText('Cole a key de typesafe.ai')

    // Passar pelo campo sem mexer não regrava o segredo.
    fireEvent.blur(input)
    expect(api.setConfig).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: ' ts-nova ' } })
    fireEvent.blur(input)
    expect(api.setConfig).toHaveBeenLastCalledWith({ typesafe: { apiKey: 'ts-nova' } })
    expect(await within(secao('TypeSafe')).findByText('Salvo')).toBeTruthy()
    fireEvent.blur(input)
    expect(api.setConfig).toHaveBeenCalledTimes(1)
  })
})

// Antes havia um botão Salvar que juntava voz, Ollama, DeepSeek e Kimi. Agora
// cada campo grava sozinho, só o que mudou.
describe('Configurações: tudo grava na hora', () => {
  it('Modelos e contas: chave do Kimi e instruções gravam ao sair do campo; Ollama e DeepSeek também', async () => {
    const api = stubApi({ ...DEFAULT_CONFIG })
    await viewTab('modelos')

    const kimi = screen.getByLabelText('Chave do Kimi Code')
    fireEvent.change(kimi, { target: { value: ' sk-kimi-teste ' } })
    expect(api.setConfig).not.toHaveBeenCalled()
    fireEvent.blur(kimi)
    expect(api.setConfig).toHaveBeenLastCalledWith({ kimi: { apiKey: 'sk-kimi-teste', models: [] } })

    const instrucoes = screen.getByLabelText('Instruções da organização para modelos não Claude')
    fireEvent.change(instrucoes, { target: { value: 'Responda em português.' } })
    fireEvent.blur(instrucoes)
    expect(api.setConfig).toHaveBeenLastCalledWith({ externalOrgInstructions: 'Responda em português.' })

    const ollama = screen.getByLabelText('API key do Ollama')
    fireEvent.change(ollama, { target: { value: 'ol-1' } })
    fireEvent.keyDown(ollama, { key: 'Enter' })
    expect(api.setConfig).toHaveBeenLastCalledWith({ ollama: { apiKey: 'ol-1' } })
    fireEvent.click(secao('Ollama Cloud').querySelector('input[type="checkbox"]')!)
    expect(api.setConfig).toHaveBeenLastCalledWith({ ollama: { enabled: true } })

    const deepseek = screen.getByLabelText('API key da DeepSeek')
    fireEvent.change(deepseek, { target: { value: 'ds-1' } })
    fireEvent.blur(deepseek)
    expect(api.setConfig).toHaveBeenLastCalledWith({ deepseek: { apiKey: 'ds-1' } })

    const chamadas = api.setConfig.mock.calls.length
    for (const campo of [kimi, instrucoes, ollama, deepseek]) fireEvent.blur(campo)
    expect(api.setConfig).toHaveBeenCalledTimes(chamadas)
  })

  it('Voz: trocar a voz ou a velocidade grava só o campo', async () => {
    const api = stubApi({ ...DEFAULT_CONFIG })
    await viewTab('voz')
    const [voz, velocidade] = Array.from(document.querySelectorAll<HTMLSelectElement>('.settings-voice-row select'))

    fireEvent.change(voz, { target: { value: 'pm_alex' } })
    expect(api.setConfig).toHaveBeenLastCalledWith({ voice: { voice: 'pm_alex' } })
    const outra = Array.from(velocidade.options).find((o) => o.value !== velocidade.value)!.value
    fireEvent.change(velocidade, { target: { value: outra } })
    expect(api.setConfig).toHaveBeenLastCalledWith({ voice: { speed: Number(outra) } })
  })

  it('Voz: escolher a OpenAI pede a chave, troca a lista de vozes e testa por ela', async () => {
    const api = stubApi({ ...DEFAULT_CONFIG })
    const speak = vi.fn(async () => ({ ok: false, error: 'x' }))
    Object.assign(api, { speak })
    await viewTab('voz')
    expect(screen.queryByLabelText('Chave da OpenAI')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: /OpenAI/ }))
    expect(api.setConfig).toHaveBeenLastCalledWith({ voice: { engine: 'openai' } })

    const chave = screen.getByLabelText('Chave da OpenAI')
    fireEvent.change(chave, { target: { value: ' sk-1 ' } })
    fireEvent.keyDown(chave, { key: 'Enter' })
    expect(api.setConfig).toHaveBeenLastCalledWith({ voice: { openaiKey: 'sk-1' } })

    fireEvent.change(document.querySelector('.settings-voice-row select')!, { target: { value: 'cedar' } })
    expect(api.setConfig).toHaveBeenLastCalledWith({ voice: { openaiVoice: 'cedar' } })
    fireEvent.click(screen.getByRole('button', { name: 'Testar voz' }))
    expect(speak).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ engine: 'openai', openaiVoice: 'cedar' }))
  })

  it('Sistema: um bloco só, com as duas caixas gravando cada uma a sua chave', async () => {
    const api = stubApi({ ...DEFAULT_CONFIG, preventSleepWhileBusy: false, manterAcordadoTarefas: true })
    await viewTab('sistema')
    const bloco = secao(/Manter o PC acordado/)
    expect(screen.getByRole('tabpanel').querySelectorAll('section')).toHaveLength(1)
    const [trabalhando, tarefas] = within(bloco).getAllByRole('checkbox') as HTMLInputElement[]
    expect([trabalhando.checked, tarefas.checked]).toEqual([false, true])

    fireEvent.click(trabalhando)
    expect(api.setConfig).toHaveBeenLastCalledWith({ preventSleepWhileBusy: true })
    fireEvent.click(tarefas)
    expect(api.setConfig).toHaveBeenLastCalledWith({ manterAcordadoTarefas: false })
  })
})

describe('Configurações → Assistentes', () => {
  it('o modelo do Memorista só aparece depois de abrir "Avançado", que mostra o modelo atual; o Vigia saiu', async () => {
    const api = stubApi({ ...DEFAULT_CONFIG, memorista: { ...DEFAULT_CONFIG.memorista, enabled: true, model: 'claude-sonnet-5-6' } })
    await viewTab('assistentes')
    expect(screen.queryByText(/Vigia/)).toBeNull()
    const memorista = within(secao('Memorista'))
    expect(screen.queryByLabelText('Modelo do Memorista')).toBeNull()

    const avancado = memorista.getByRole('button', { name: /Avançado/ })
    expect(avancado.getAttribute('aria-expanded')).toBe('false')
    expect(avancado.textContent).toContain('Sonnet 5.6')
    fireEvent.click(avancado)
    expect(avancado.getAttribute('aria-expanded')).toBe('true')

    const modelo = memorista.getByLabelText('Modelo do Memorista') as HTMLSelectElement
    expect(modelo.value).toBe('claude-sonnet-5-6')
    fireEvent.change(modelo, { target: { value: 'claude-haiku-5-5' } })
    expect(api.setConfig).toHaveBeenLastCalledWith({ memorista: { model: 'claude-haiku-5-5' } })
  })

  it('Memorista, PO e Scrum Master também guardam o modelo em "Avançado"; "Pode parar envios" saiu da tela', async () => {
    stubApi({ ...DEFAULT_CONFIG, memorista: { ...DEFAULT_CONFIG.memorista, enabled: true } })
    await viewTab('assistentes')
    for (const rotulo of ['Modelo do Memorista', 'Modelo do PO', 'Modelo do Scrum Master']) {
      expect(screen.queryByLabelText(rotulo)).toBeNull()
    }
    fireEvent.click(within(secao('Scrum Master')).getByRole('button', { name: /Avançado/ }))
    expect(screen.getByLabelText('Modelo do Scrum Master')).toBeTruthy()
    expect(screen.queryByText(/Pode parar envios/)).toBeNull()
  })

  it('o classificador do modo automático fica em Modelos e contas, com o modelo em "Avançado"', async () => {
    const api = stubApi({ ...DEFAULT_CONFIG })
    await viewTab('modelos')
    expect(screen.queryByLabelText('Modelo do classificador do modo automático')).toBeNull()
    fireEvent.click(within(secao('Permissões no Modo Automático')).getByRole('button', { name: /Avançado/ }))
    const modelo = screen.getByLabelText('Modelo do classificador do modo automático') as HTMLSelectElement
    const outro = Array.from(modelo.options).find((o) => o.value !== modelo.value)!.value
    fireEvent.change(modelo, { target: { value: outro } })
    expect(api.setConfig).toHaveBeenLastCalledWith({ autoModeClassifierModel: outro })
  })
})

describe('usePlanningModel — o seletor do chat de planejamento', () => {
  function Probe(): JSX.Element {
    const { config, setModel, setEffort } = usePlanningModel()
    return (
      <div>
        <span data-testid="cfg">{`${config.model}|${config.effort}`}</span>
        <button type="button" onClick={() => setModel('claude-sonnet-5-6')}>sonnet</button>
        <button type="button" onClick={() => setEffort('xhigh')}>xhigh</button>
      </div>
    )
  }

  it('lê a config salva e grava modelo e esforço pelo setConfig', async () => {
    const api = stubApi({ ...DEFAULT_CONFIG, planning: { model: 'auto', effort: 'medium' } })
    render(<Probe />)
    await waitFor(() => expect(api.getConfig).toHaveBeenCalled())
    expect(screen.getByTestId('cfg').textContent).toBe('auto|medium')

    fireEvent.click(screen.getByText('sonnet'))
    expect(api.setConfig).toHaveBeenLastCalledWith({ planning: { model: 'claude-sonnet-5-6', effort: 'medium' } })
    fireEvent.click(screen.getByText('xhigh'))
    expect(api.setConfig).toHaveBeenLastCalledWith({ planning: { model: 'claude-sonnet-5-6', effort: 'xhigh' } })
    expect(screen.getByTestId('cfg').textContent).toBe('claude-sonnet-5-6|xhigh')
  })
})

describe('Configurações → Permissões: controle do computador por sistema', () => {
  const comPlataforma = (platform: NodeJS.Platform, desktop?: string): void => {
    const api = stubApi({ ...DEFAULT_CONFIG }) as unknown as { plataforma: unknown }
    api.plataforma = capacidadesDoSistema(platform, desktop)
  }

  it('Linux com KDE: "Permitir controle do computador" e o aviso da autorização do KDE', async () => {
    comPlataforma('linux', 'KDE')
    await view()
    await waitFor(() => expect(screen.getByText(/Permitir controle do computador/)).toBeTruthy())
    expect(screen.queryByText(/Permitir controle do Windows/)).toBeNull()
    expect(screen.getByText(/o KDE pede a sua autorização/)).toBeTruthy()
  })

  it('Windows: texto de sempre, sem aviso do KDE', async () => {
    comPlataforma('win32')
    await view()
    await waitFor(() => expect(screen.getByText(/Permitir controle do Windows/)).toBeTruthy())
    expect(screen.queryByText(/KDE/)).toBeNull()
  })

  it('Linux sem KDE e Mac: a opção não aparece', async () => {
    comPlataforma('linux', 'GNOME')
    await view()
    await waitFor(() => expect(screen.getAllByRole('button').length).toBeGreaterThan(0))
    expect(screen.queryByText(/Permitir controle do (computador|Windows)/)).toBeNull()
    cleanup()
    comPlataforma('darwin')
    await view()
    await waitFor(() => expect(screen.getAllByRole('button').length).toBeGreaterThan(0))
    expect(screen.queryByText(/Permitir controle do (computador|Windows)/)).toBeNull()
  })
})
