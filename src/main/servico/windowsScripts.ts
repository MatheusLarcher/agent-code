/**
 * Os scripts PowerShell que rodam como administrador (UMA confirmação do UAC cada)
 * para instalar e, no plano B, remover o vigia. A senha da conta NUNCA entra aqui:
 * ela vai depois, pelo canal protegido do próprio vigia (windows.ts).
 */
import { psQuote } from '../adminRun/adminRun'
import type { AlvoApp } from './contrato'

export const VIGIA_SERVICO = 'AgentCodeVigia'
export const VIGIA_EXE = 'AgentCode.Vigia.exe'
/** Marca que o script de instalação escreve no fim: sem ela, a instalação não terminou. */
export const VIGIA_INSTALADO_OK = 'VIGIA-INSTALADO-OK'
export const VIGIA_REMOVIDO_OK = 'VIGIA-REMOVIDO-OK'

/** Pasta do vigia: fora da instalação (a troca de versão renomeia a pasta do app inteira). */
export function pastaDoVigia(env: NodeJS.ProcessEnv = process.env): string {
  return `${(env.ProgramData || 'C:\\ProgramData').replace(/[\\/]+$/, '')}\\AgentCode\\Vigia`
}

export interface ContaWindows {
  usuario: string
  dominio: string
  sid: string
}

/** O que o vigia lê de `vigia.json` (AgentCode.Vigia/Config.cs). */
export function configDoVigia(alvo: AlvoApp, conta: ContaWindows): Record<string, unknown> {
  return {
    exe: alvo.exe,
    args: alvo.args,
    cwd: alvo.cwd,
    ambiente: alvo.ambiente,
    marcaTroca: alvo.marcaTroca,
    pastasAlta: alvo.pastasAlta,
    usuario: conta.usuario,
    dominio: conta.dominio,
    usuarioSid: conta.sid
  }
}

const SID_RE = /^S-1-5-21(-\d+){4}$/

/**
 * Para o vigia antigo (se houver), copia o novo para a pasta protegida (só
 * administradores escrevem: um serviço do sistema não pode ler DLL de pasta
 * gravável por usuário comum), grava a configuração e cria o serviço com
 * recuperação automática do próprio Windows.
 */
export function scriptInstalar(origem: string, alvo: AlvoApp, conta: ContaWindows, env: NodeJS.ProcessEnv = process.env): string {
  if (!SID_RE.test(conta.sid)) throw new Error(`SID de conta inesperado: ${conta.sid}`)
  const pasta = pastaDoVigia(env)
  const json = JSON.stringify(configDoVigia(alvo, conta))
  return [
    "$ErrorActionPreference = 'Stop'",
    `$Nome = ${psQuote(VIGIA_SERVICO)}`,
    `$Pasta = ${psQuote(pasta)}`,
    `$Origem = ${psQuote(origem)}`,
    `$Exe = Join-Path $Pasta ${psQuote(VIGIA_EXE)}`,
    '$s = Get-Service -Name $Nome -ErrorAction SilentlyContinue',
    "if ($s) { if ($s.Status -ne 'Stopped') { Stop-Service -Name $Nome -Force -ErrorAction SilentlyContinue }; sc.exe delete $Nome | Out-Null; Start-Sleep -Milliseconds 800 }",
    'New-Item -ItemType Directory -Force -Path $Pasta | Out-Null',
    // Sem herança: SYSTEM e Administradores com controle total, Usuários só leem e executam.
    "icacls $Pasta /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX' | Out-Null",
    'if ($LASTEXITCODE -ne 0) { throw "icacls falhou ($LASTEXITCODE)" }',
    '$copiou = $false',
    'for ($i = 0; $i -lt 40 -and -not $copiou; $i++) { try { Copy-Item -LiteralPath $Origem -Destination $Exe -Force; $copiou = $true } catch { Start-Sleep -Milliseconds 250 } }',
    'if (-not $copiou) { throw "não deu para copiar o vigia para $Exe" }',
    `[IO.File]::WriteAllText((Join-Path $Pasta 'vigia.json'), ${psQuote(json)}, (New-Object Text.UTF8Encoding $false))`,
    "New-Service -Name $Nome -BinaryPathName ('\"' + $Exe + '\" servico') -DisplayName 'Agent Code - vigia do modo servico' -Description 'Mantem o Agent Code aberto na sua conta: abre no login, reabre se fechar e aplica a prioridade.' -StartupType Automatic | Out-Null",
    'sc.exe failure $Nome reset= 86400 actions= restart/3000/restart/3000/restart/10000 | Out-Null',
    'Start-Service -Name $Nome',
    `'${VIGIA_INSTALADO_OK}'`
  ].join('\r\n')
}

/**
 * Plano B do desligar (o vigia não respondeu): para e remove o serviço e roda o
 * `limpar` do vigia que veio com o app (login automático, segredo, energia),
 * depois apaga a pasta. Cada passo tolera já estar desfeito.
 */
export function scriptRemover(origem: string, env: NodeJS.ProcessEnv = process.env): string {
  const pasta = pastaDoVigia(env)
  return [
    "$ErrorActionPreference = 'Continue'",
    `$Nome = ${psQuote(VIGIA_SERVICO)}`,
    `$Pasta = ${psQuote(pasta)}`,
    '$s = Get-Service -Name $Nome -ErrorAction SilentlyContinue',
    'if ($s) { Stop-Service -Name $Nome -Force -ErrorAction SilentlyContinue; sc.exe delete $Nome | Out-Null }',
    `& ${psQuote(origem)} limpar $Pasta`,
    'if ($LASTEXITCODE -ne 0) { throw "a limpeza do vigia falhou ($LASTEXITCODE)" }',
    'for ($i = 0; $i -lt 20 -and (Test-Path -LiteralPath $Pasta); $i++) { try { Remove-Item -LiteralPath $Pasta -Recurse -Force } catch { Start-Sleep -Milliseconds 250 } }',
    `'${VIGIA_REMOVIDO_OK}'`
  ].join('\r\n')
}
