import { capacidadesDoSistema, type CapacidadesPlataforma } from '@shared/platform'

/**
 * Sistema e capacidades na tela: o objeto que o preload entrega em `window.api.plataforma`.
 * Sem ele (testes, app do celular), a mesma conta pelo `navigator.platform`; vazio ou
 * desconhecido conta como Windows, o sistema de sempre do app.
 */
export function plataformaDaTela(): CapacidadesPlataforma {
  const api = typeof window !== 'undefined' ? (window as unknown as { api?: { plataforma?: CapacidadesPlataforma } }).api : undefined
  if (api?.plataforma) return api.plataforma
  const nav = typeof navigator !== 'undefined' ? navigator.platform ?? '' : ''
  return capacidadesDoSistema(/^mac/i.test(nav) ? 'darwin' : /linux|x11|bsd/i.test(nav) ? 'linux' : 'win32')
}

/** "Windows" ou "computador": o que entra em "Controle do …" nos avisos da tela. */
export function alvoDoControleNaTela(): string {
  return plataformaDaTela().sistema === 'windows' ? 'Windows' : 'computador'
}
