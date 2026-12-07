import { ipcRenderer } from 'electron'
import { GithubChannels, type GithubApi, type GithubLoginState } from '../shared/github'

/** A parte da conta do GitHub do window.api (handlers em main/github/githubIpc.ts). */
export const githubApi: GithubApi = {
  githubStatus: () => ipcRenderer.invoke(GithubChannels.status),
  githubLoginStart: () => ipcRenderer.invoke(GithubChannels.loginStart),
  githubLoginCancel: () => ipcRenderer.invoke(GithubChannels.loginCancel),
  githubLoginState: () => ipcRenderer.invoke(GithubChannels.loginState),
  githubDisconnect: () => ipcRenderer.invoke(GithubChannels.disconnect),
  onGithubLoginChanged: (cb) => {
    const listener = (_e: unknown, state: GithubLoginState): void => cb(state)
    ipcRenderer.on(GithubChannels.loginChanged, listener)
    return () => void ipcRenderer.removeListener(GithubChannels.loginChanged, listener)
  }
}
