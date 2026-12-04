import { dialog, type BrowserWindow } from 'electron'
import { GithubChannels } from '../../shared/github'
import { chromeBridgeStatus } from '../chromeBridge/runtime'
import { chromeBridge } from '../chromeBridge/state'
import { loadConfig } from '../config'
import type { FetchLike } from './deviceFlow'
import { GithubLogin, githubClientId } from './githubLogin'
import { loadGithubAuth } from './githubAuthStore'
import { loadCloneRoot, saveCloneRoot } from './cloneRoot'
import { registerGithubReposIpc, type ReposIpcDeps } from './reposIpc'

/**
 * Liga a sessão de login ao app de verdade: fetch global, ponte do Chrome só
 * com "Permitir controle do Chrome" ligado e a extensão conectada, e o evento
 * para a tela. Fora daqui o login não conhece Electron (testável sozinho).
 */
export function createGithubLogin(send: (channel: string, payload: unknown) => void): GithubLogin {
  return new GithubLogin({
    clientId: () => githubClientId(),
    fetchFn: ((url, init) => fetch(url, init)) as FetchLike,
    autoBridge: () => (loadConfig().chromeControlEnabled === true && chromeBridgeStatus().connected ? chromeBridge() : null),
    emit: (state) => send(GithubChannels.loginChanged, state)
  })
}

/** Lista de repositórios e clonar, ligados ao app (token só aqui, no main). */
export function wireGithubRepos(
  ipcMain: ReposIpcDeps['ipcMain'], send: (channel: string, payload: unknown) => void, window: () => BrowserWindow | null
): void {
  registerGithubReposIpc({
    ipcMain, send,
    auth: async () => { const a = await loadGithubAuth(); return a ? { token: a.token, login: a.login } : null },
    fetchFn: ((url, init) => fetch(url, init)) as FetchLike,
    clientId: () => githubClientId(),
    loadRoot: () => loadCloneRoot(),
    saveRoot: (value) => saveCloneRoot(value),
    pickDirectory: async (current) => {
      const win = window()
      const opts = { properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>, defaultPath: current }
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      return res.canceled ? null : res.filePaths[0] ?? null
    }
  })
}
