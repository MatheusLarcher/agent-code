import { capacidadesDoSistema, type CapacidadesPlataforma } from '../../shared/platform'

export { capacidadesDoSistema, sistemaDe } from '../../shared/platform'
export type { BrilhoApp, CapacidadesPlataforma, ElevacaoApp, SistemaApp } from '../../shared/platform'

/**
 * As capacidades deste processo. Quem decide "isto existe aqui?" pergunta a esta
 * função em vez de comparar `process.platform === 'win32'`. Teste: passe a
 * plataforma (`plataforma('linux', 'KDE')`) — o valor sem argumento é calculado
 * uma vez, com o `XDG_CURRENT_DESKTOP` do processo.
 */
let atual: CapacidadesPlataforma | null = null

export function plataforma(platform?: string, desktop?: string): CapacidadesPlataforma {
  if (platform !== undefined) return capacidadesDoSistema(platform, desktop)
  atual ??= capacidadesDoSistema(process.platform, process.env.XDG_CURRENT_DESKTOP)
  return atual
}
