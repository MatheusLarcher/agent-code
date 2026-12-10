import { dirname } from 'node:path'
import type { AlvoApp, PlataformaServico } from './contrato'
import { PlataformaWindows } from './windows'

/** A plataforma do modo serviço neste sistema; null onde ele ainda não existe (Linux: prompt 4). */
export function plataformaServicoDoSistema(sistema: NodeJS.Platform = process.platform): PlataformaServico | null {
  return sistema === 'win32' ? new PlataformaWindows() : null
}

export interface AlvoEntrada {
  empacotado: boolean
  execPath: string
  appPath: string
  marcaTroca: string
  /** `bin` do Postgres embutido: a pasta dele vai para prioridade Alta. */
  postgresBin: string | null
  env: NodeJS.ProcessEnv
}

/**
 * Como o vigia reabre ESTE app. Instalado: o próprio executável. Em desenvolvimento
 * (só testes), o electron.exe com a pasta do app e a pasta de dados da instância
 * isolada — é assim que o vigia de teste aponta para a cópia isolada, nunca para o
 * app instalado em uso.
 */
export function alvoDoApp(e: AlvoEntrada): AlvoApp {
  const ambiente: Record<string, string> = {}
  const dados = e.env.AGENT_CODE_DEV_DATA_DIR
  if (!e.empacotado && dados) ambiente.AGENT_CODE_DEV_DATA_DIR = dados
  return {
    exe: e.execPath,
    args: e.empacotado ? [] : [e.appPath],
    cwd: e.empacotado ? dirname(e.execPath) : e.appPath,
    ambiente,
    marcaTroca: e.marcaTroca,
    pastasAlta: e.postgresBin ? [dirname(e.postgresBin)] : []
  }
}
