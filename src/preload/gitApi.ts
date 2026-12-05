import { ipcRenderer } from 'electron'
import { GitChannels, type GitApi } from '../shared/git'

/** A parte git/GitHub do window.api (canais em shared/git.ts, handlers em main/git/). */
export const gitApi: GitApi = {
  gitState: (cwd) => ipcRenderer.invoke(GitChannels.state, cwd),
  gitInstall: () => ipcRenderer.invoke(GitChannels.install),
  gitPrepareSave: (cwd) => ipcRenderer.invoke(GitChannels.prepareSave, cwd),
  gitSuggestMessage: (cwd, files, convId) => ipcRenderer.invoke(GitChannels.suggestMessage, { cwd, files, convId }),
  gitCommit: (request) => ipcRenderer.invoke(GitChannels.commit, request)
}
