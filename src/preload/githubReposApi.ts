import { ipcRenderer } from 'electron'
import { GithubReposChannels, type GithubCloneProgress, type GithubReposApi } from '../shared/githubRepos'

/** Lista de projetos do GitHub e clonar (handlers em main/github/reposIpc.ts). */
export const githubReposApi: GithubReposApi = {
  githubRepos: (page) => ipcRenderer.invoke(GithubReposChannels.list, page),
  githubClone: (fullName) => ipcRenderer.invoke(GithubReposChannels.clone, fullName),
  githubCloneCancel: () => ipcRenderer.invoke(GithubReposChannels.cloneCancel),
  githubCloneRoot: () => ipcRenderer.invoke(GithubReposChannels.cloneRoot),
  githubPickCloneRoot: () => ipcRenderer.invoke(GithubReposChannels.pickCloneRoot),
  onGithubCloneProgress: (cb) => {
    const listener = (_e: unknown, p: GithubCloneProgress): void => cb(p)
    ipcRenderer.on(GithubReposChannels.cloneProgress, listener)
    return () => void ipcRenderer.removeListener(GithubReposChannels.cloneProgress, listener)
  }
}
