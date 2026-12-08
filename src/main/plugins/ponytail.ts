// Ponytail (modo "dev preguiçoso") instalado sozinho na máquina e nas contas do app.
// O CLI embutido faz a instalação; aqui só se decide SE precisa rodar. Contas extras ligam
// `plugins/` à pasta da máquina (accountDirs.ts), então depois da primeira elas já enxergam o plugin.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { claudeCliPath } from '../claudeCli'

export const PONYTAIL_ID = 'ponytail@ponytail'
export const PONYTAIL_MARKETPLACE = 'DietrichGebert/ponytail'

export type RodarCli = (args: string[], env: NodeJS.ProcessEnv) => Promise<{ code: number; stderr: string }>
export type EstadoPonytail = 'instalado' | 'desligado' | 'ausente'
export type ResultadoPonytail = 'ja-instalado' | 'desligado' | 'instalado' | 'falhou'

function lerJson(arquivo: string): unknown {
  try {
    return existsSync(arquivo) ? (JSON.parse(readFileSync(arquivo, 'utf8')) as unknown) : undefined
  } catch {
    return undefined // JSON quebrado: tratado como se não existisse
  }
}

function chave(obj: unknown, nome: string): unknown {
  return typeof obj === 'object' && obj !== null ? (obj as Record<string, unknown>)[nome] : undefined
}

/** Pastas sem repetição (no Windows, a caixa da letra não diferencia). */
function unicas(dirs: string[]): string[] {
  const vistas = new Set<string>()
  return dirs.filter((dir) => {
    const id = process.platform === 'win32' ? resolve(dir).toLowerCase() : resolve(dir)
    if (vistas.has(id)) return false
    vistas.add(id)
    return true
  })
}

/** Desligado de propósito ganha de instalado: o usuário decidiu, o app não religa. */
export function estadoPonytail(configDir: string): EstadoPonytail {
  const settings = lerJson(join(configDir, 'settings.json'))
  if (chave(chave(settings, 'enabledPlugins'), PONYTAIL_ID) === false) return 'desligado'
  const instalados = lerJson(join(configDir, 'plugins', 'installed_plugins.json'))
  return chave(chave(instalados, 'plugins'), PONYTAIL_ID) !== undefined ? 'instalado' : 'ausente'
}

/** Instala se faltar. Nunca lança: sem internet ou sem GitHub o app abre igual e tenta na próxima abertura. */
export async function garantirPonytail(configDir: string, rodar: RodarCli): Promise<ResultadoPonytail> {
  const estado = estadoPonytail(configDir)
  if (estado === 'instalado') return 'ja-instalado'
  if (estado === 'desligado') return 'desligado'
  const env = { CLAUDE_CONFIG_DIR: configDir }
  try {
    // O marketplace pode já existir (o `add` falha nesse caso): quem decide é o `install`.
    await rodar(['plugin', 'marketplace', 'add', PONYTAIL_MARKETPLACE], env)
    const instalou = await rodar(['plugin', 'install', PONYTAIL_ID], env)
    if (instalou.code === 0) return 'instalado'
    console.warn(`[ponytail] instalação falhou em ${configDir}: ${instalou.stderr.slice(0, 200)}`)
  } catch (error) {
    console.warn(`[ponytail] não consegui rodar o CLI em ${configDir}:`, (error as Error).message)
  }
  return 'falhou'
}

/** A instalação que já está rodando (abertura do app ou botão): quem chega no meio espera por ela. */
let emAndamento: Promise<ResultadoPonytail[]> | null = null

/**
 * Uma pasta por vez (o CLI grava no mesmo registro de marketplaces); repetidas rodam uma vez só.
 * Duas chamadas ao mesmo tempo não rodam dois CLIs: dois processos gravando `known_marketplaces.json`
 * e `installed_plugins.json` juntos podem estragar o registro de plugins do usuário.
 */
export function garantirPonytailEmTudo(dirs: string[], rodar: RodarCli): Promise<ResultadoPonytail[]> {
  if (emAndamento) return emAndamento
  const rodada = (async () => {
    const resultados: ResultadoPonytail[] = []
    for (const dir of unicas(dirs)) resultados.push(await garantirPonytail(dir, rodar))
    return resultados
  })().finally(() => {
    emAndamento = null
  })
  emAndamento = rodada
  return rodada
}

/** O CLI embutido do app, com a pasta de configuração da conta no ambiente. */
export const rodarCliEmbutido: RodarCli = (args, env) =>
  new Promise((ok, falha) => {
    execFile(
      claudeCliPath(),
      args,
      { env: { ...process.env, ...env }, timeout: 120_000, windowsHide: true },
      (error, _stdout, stderr) => {
        if (!error) return ok({ code: 0, stderr })
        const code = (error as NodeJS.ErrnoException & { code?: unknown }).code
        // Código de saída do processo é número; ENOENT/timeout etc. vêm como texto ou sinal.
        if (typeof code === 'number') return ok({ code, stderr })
        falha(error)
      }
    )
  })
