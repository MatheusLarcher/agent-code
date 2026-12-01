/**
 * Em que sistema o app está e o que ele pode fazer ali. Fonte ÚNICA: o processo
 * principal (main/platform) e o preload (que entrega à tela) calculam pelo mesmo
 * `capacidadesDoSistema`, sem ida e volta. Comparação de caminho (maiúsculas,
 * barras) NÃO passa por aqui: só o que decide "isto existe neste sistema?".
 */

export type SistemaApp = 'windows' | 'linux' | 'mac'

/** Como o app consegue rodar algo como administrador. */
export type ElevacaoApp = 'uac' | 'polkit' | 'nenhuma'

/** Por onde o brilho da tela é lido/ajustado; no Linux só vale se o arquivo for gravável (conferido na hora). */
export type BrilhoApp = 'wmi' | 'sysfs' | 'nenhum'

export interface CapacidadesPlataforma {
  sistema: SistemaApp
  /** Ferramentas windows_* (UI Automation). Linux fica para a fase 2. */
  controleJanelas: boolean
  /** Troca rápida da atualização (7-Zip + cmd/PowerShell). */
  trocaRapidaAtualizacao: boolean
  brilhoTela: BrilhoApp
  elevacao: ElevacaoApp
  /** Atualização automática pelo feed (o Mac do fork continua manual). */
  atualizacaoAutomatica: boolean
}

/** `process.platform` → sistema. Qualquer Unix que não seja o Mac segue o ramo Linux. */
export function sistemaDe(platform: string): SistemaApp {
  if (platform === 'win32') return 'windows'
  if (platform === 'darwin') return 'mac'
  return 'linux'
}

export function capacidadesDoSistema(platform: string): CapacidadesPlataforma {
  const sistema = sistemaDe(platform)
  return {
    sistema,
    controleJanelas: sistema === 'windows',
    trocaRapidaAtualizacao: sistema === 'windows',
    brilhoTela: sistema === 'windows' ? 'wmi' : sistema === 'linux' ? 'sysfs' : 'nenhum',
    elevacao: sistema === 'windows' ? 'uac' : sistema === 'linux' ? 'polkit' : 'nenhuma',
    atualizacaoAutomatica: sistema !== 'mac'
  }
}
