import { ipcRenderer } from 'electron'
import { GitBranchChannels, type GitBranchApi } from '../shared/gitBranches'
import { GitNetworkChannels, type GitNetworkApi } from '../shared/gitNetwork'

export const gitNetworkApi: GitNetworkApi & GitBranchApi = {
  gitBranches: (cwd) => ipcRenderer.invoke(GitBranchChannels.list, cwd),
  gitBringBranch: (cwd, name) => ipcRenderer.invoke(GitBranchChannels.bring, cwd, name),
  gitBranchDiff: (cwd, name, path, from) => ipcRenderer.invoke(GitBranchChannels.diff, cwd, name, path, from),
  gitWorkingDiff: (cwd, path) => ipcRenderer.invoke(GitBranchChannels.workingDiff, cwd, path),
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
