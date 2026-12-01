import { capacidadesDoSistema, type CapacidadesPlataforma } from '../../shared/platform'

export { capacidadesDoSistema, sistemaDe } from '../../shared/platform'
export type { BrilhoApp, CapacidadesPlataforma, ElevacaoApp, SistemaApp } from '../../shared/platform'

/**
 * As capacidades deste processo. Quem decide "isto existe aqui?" pergunta a esta
 * função em vez de comparar `process.platform === 'win32'`. Teste: passe a
 * plataforma (`plataforma('linux')`) — o valor sem argumento é calculado uma vez.
 */
let atual: CapacidadesPlataforma | null = null

export function plataforma(platform?: string): CapacidadesPlataforma {
  if (platform !== undefined) return capacidadesDoSistema(platform)
  atual ??= capacidadesDoSistema(process.platform)
  return atual
}
