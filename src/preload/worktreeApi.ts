import { ipcRenderer } from 'electron'
import { WorktreeChannels, type WorktreeApi } from '../shared/worktreeIpc'

export const worktreeApi: WorktreeApi = {
  worktreeCriar: (req) => ipcRenderer.invoke(WorktreeChannels.criar, req),
  worktreeRemover: (req) => ipcRenderer.invoke(WorktreeChannels.remover, req),
  worktreeJuntar: (req) => ipcRenderer.invoke(WorktreeChannels.juntar, req),
  worktreeAbrirPr: (req) => ipcRenderer.invoke(WorktreeChannels.abrirPr, req),
  worktreeEstadoPr: (req) => ipcRenderer.invoke(WorktreeChannels.estadoPr, req),
  worktreeIssues: (req) => ipcRenderer.invoke(WorktreeChannels.issues, req)
}
