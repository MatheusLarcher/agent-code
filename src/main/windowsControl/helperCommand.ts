import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { capacidadesDoSistema } from '../platform'
import type { HelperCommand } from './client'

/**
 * O que muda por sistema no controle de janelas: qual ajudante iniciar e como
 * as mensagens chamam o recurso. Windows: o .exe (.NET, UI Automation). Linux
 * (só KDE Plasma): `python3 -I agentcode_linux_control.py --state-dir …`, mesmo
 * protocolo NDJSON.
 */

export const LINUX_HELPER_SCRIPT = 'agentcode_linux_control.py'

/** "Windows" ou "computador": entra em "Controle do …", "A ação do … foi interrompida". */
export function alvoDoControle(platform: string): string {
  return platform === 'win32' ? 'Windows' : 'computador'
}

/** Recusa padronizada quando o toggle está desligado (nome igual ao da tela de Configurações). */
export function mensagemControleDesativado(platform: string): string {
  const alvo = alvoDoControle(platform)
  return `Controle do ${alvo} desativado. Ative “Permitir controle do ${alvo}” nas Configurações.`
}

/** Recusa quando o sistema não tem controle de janelas (Mac; Linux fora do KDE). */
export function mensagemControleIndisponivel(platform: string): string {
  if (platform === 'linux') return 'O controle do computador no Linux exige o KDE Plasma.'
  return 'O controle de aplicativos está disponível apenas no Windows e no Linux com KDE Plasma.'
}

export function controleSuportado(platform: string, desktop: string | undefined): boolean {
  return capacidadesDoSistema(platform, desktop).controleJanelas
}

/**
 * Valida `windowsControlEnabled` vindo do renderer (config ou interruptor): só booleano,
 * e ligar só onde há ajudante — no Mac e no Linux fora do KDE seria uma permissão morta.
 * Desligar é sempre aceito.
 */
export function validarPedidoDeControle(patch: { windowsControlEnabled?: unknown }, platform: string, desktop: string | undefined): void {
  if (!('windowsControlEnabled' in patch)) return
  if (typeof patch.windowsControlEnabled !== 'boolean') throw new TypeError('windowsControlEnabled deve ser booleano.')
  if (patch.windowsControlEnabled && !controleSuportado(platform, desktop)) {
    throw new Error(mensagemControleIndisponivel(platform))
  }
}

export function helperCommand(platform: string = process.platform): string | HelperCommand {
  if (platform === 'win32') return resolveWindowsHelper()
  return {
    command: 'python3',
    args: ['-I', resolveLinuxScript(), '--state-dir', join(app.getPath('userData'), 'linux-control')]
  }
}

function resolveWindowsHelper(): string {
  const name = 'AgentCode.WindowsControl.exe'
  const candidates = [
    join(process.resourcesPath || process.cwd(), 'windows-control', name),
    join(process.cwd(), 'out', 'windows-control', name),
    join(process.cwd(), 'src', 'main', 'windowsControl', 'native', 'bin', 'Release', 'net8.0-windows', name)
  ]
  const found = candidates.find((candidate) => existsSync(candidate))
  if (!found) throw new Error('Helper do controle do Windows não foi compilado. Execute npm run windows-control:build.')
  return found
}

/** Instalado: <resources>/linux-control; em desenvolvimento: o fonte em src/main/linuxControl/helper. */
export function linuxScriptCandidates(resourcesPath: string, cwd: string): string[] {
  return [
    join(resourcesPath, 'linux-control', LINUX_HELPER_SCRIPT),
    join(cwd, 'src', 'main', 'linuxControl', 'helper', LINUX_HELPER_SCRIPT)
  ]
}

function resolveLinuxScript(): string {
  const candidates = linuxScriptCandidates(process.resourcesPath || process.cwd(), process.cwd())
  const found = candidates.find((candidate) => existsSync(candidate))
  if (!found) throw new Error(`Ajudante do controle do computador não encontrado (${LINUX_HELPER_SCRIPT}). Reinstale o app.`)
  return found
}
