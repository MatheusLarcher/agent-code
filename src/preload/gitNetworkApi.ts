import { ipcRenderer } from 'electron'
import { GitNetworkChannels, type GitNetworkApi } from '../shared/gitNetwork'

export const gitNetworkApi: GitNetworkApi = {
  gitNetworkInfo: (cwd) => ipcRenderer.invoke(GitNetworkChannels.info, cwd),
  gitFetch: (cwd) => ipcRenderer.invoke(GitNetworkChannels.fetch, cwd),
  gitPull: (cwd) => ipcRenderer.invoke(GitNetworkChannels.pull, cwd),
  gitPush: (cwd) => ipcRenderer.invoke(GitNetworkChannels.push, cwd),
  gitSaveAndPush: (request) => ipcRenderer.invoke(GitNetworkChannels.saveAndPush, request),
  gitWatchVisible: (request) => ipcRenderer.invoke(GitNetworkChannels.watchVisible, request),
  onGitNetworkChanged(callback) {
    const listener = (_event: Electron.IpcRendererEvent, cwd: string): void => callback(cwd)
    ipcRenderer.on(GitNetworkChannels.changed, listener)
    return () => ipcRenderer.removeListener(GitNetworkChannels.changed, listener)
  }
}
