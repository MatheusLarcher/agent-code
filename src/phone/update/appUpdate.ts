/**
 * Atualização do app (só no APK): compara a versão instalada com a do APK que o PC serve em
 * /download (`/api/app-update`). Atualizar = baixar esse APK pelo DownloadManager (ponte
 * `AgentDownload`); ao terminar, tocar na notificação abre o instalador do Android.
 */
import { isNewerVersion } from '../../shared/appVersion'
import { client, toast } from '../app/runtime'
import { isApk } from '../app/platform'
import { createStore } from '../core/store'

export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'current' | 'error'
  installed: string | null
  latest: string | null
  size: number
  /** O aviso da abertura foi dispensado ("Depois") nesta carga do app. */
  dismissed: boolean
}

export const update = createStore<UpdateState>({ status: 'idle', installed: null, latest: null, size: 0, dismissed: false })

/** Versão do APK instalado (plugin @capacitor/app pela ponte nativa); fora do APK, null. */
export async function installedVersion(): Promise<string | null> {
  if (!isApk()) return null
  try {
    const info = (await window.Capacitor?.nativePromise?.('App', 'getInfo')) as { version?: string } | undefined
    return info?.version ?? null
  } catch {
    return null
  }
}

/** Pergunta ao PC qual é o APK mais novo. `quiet`: sem aviso de erro (checagem automática). */
export async function checkUpdate(quiet = false): Promise<void> {
  if (!isApk() || update.get().status === 'checking') return
  update.set({ status: 'checking' })
  try {
    const [installed, remote] = await Promise.all([
      installedVersion(),
      client.request<{ available: boolean; version: string | null; size?: number }>('/api/app-update', { timeout: 8000 })
    ])
    const newer = remote.available && isNewerVersion(remote.version, installed)
    update.set({ status: newer ? 'available' : 'current', installed, latest: remote.version, size: remote.size ?? 0 })
  } catch {
    update.set({ status: 'error' })
    if (!quiet) toast('Não consegui verificar atualizações. Confira a conexão com o PC.', 'erro')
  }
}

/** Baixa o APK novo; o Android avisa na barra quando termina e o toque instala. */
export function startUpdate(): void {
  const { base } = client.store.get()
  const { latest } = update.get()
  const native = window.AgentDownload
  if (!base || !native || typeof native.enqueue !== 'function') {
    toast('Atualização indisponível neste aparelho.', 'erro')
    return
  }
  try {
    native.enqueue(`${base}/download`, `AgentCode-${latest ?? 'novo'}.apk`)
    toast('Baixando a atualização. Quando terminar, toque na notificação para instalar.', 'sucesso', 8000)
  } catch {
    toast('Não consegui iniciar o download.', 'erro')
  }
}

export function dismissUpdate(): void {
  update.set({ dismissed: true })
}
