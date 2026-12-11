import type { PermissionRequest } from './ipc'

/** Quem pede, para a frase da permissão/pergunta: "O subagente executor › general-purpose", "Um agente do time" ou "O agente". */
export function quemPede(req: Pick<PermissionRequest, 'agentId' | 'agentLabel'>): string {
  if (req.agentLabel) return `O subagente ${req.agentLabel}`
  return req.agentId ? 'Um agente do time' : 'O agente'
}
