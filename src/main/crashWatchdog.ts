// Queda do processo principal (estouro do teto de heap do V8 em ~4 GB, que o Electron não
// deixa subir; o OOM-killer do sistema; um crash nativo): nada dentro do app consegue reabri-lo
// depois de morto. Aqui, um vigia SEPARADO (um Node puro, solto do app) espera o pid sumir e,
// se o app não saiu pelo caminho normal, abre o app de novo.
//
// "Saída normal" = o app gravou o marcador `clean-<pid>` no `process.on('exit')` (X, app.quit,
// app.exit, atualização, reinício agendado, SIGTERM do desligamento). Quem morre de OOM não
// chega a esse evento. Sem marcador = queda = reabre.
//
// Contra laço de reabertura (app que cai ao abrir): no máximo MAX_AUTO_RESTARTS em
// RESTART_WINDOW_MS, contados em `restarts.json` (lista de instantes); passou disso, desiste.
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const MAX_AUTO_RESTARTS = 3
export const RESTART_WINDOW_MS = 10 * 60_000
/** Espera antes de reabrir: o Windows/KDE ainda soltando a trava de instância única. */
export const RELAUNCH_DELAY_MS = 3_000
export const WATCHDOG_DIR = 'watchdog'
const HISTORY_FILE = 'restarts.json'
/** Variáveis do vigia que o app reaberto não pode herdar (ele rodaria como Node). */
const NOT_INHERITED = ['ELECTRON_RUN_AS_NODE', 'APPDIR', 'APPIMAGE', 'ARGV0', 'OWD']

/** Roda em Node puro: argv = pid, marcador, histórico, máximo, janela, atraso, executável. */
export const WATCHDOG_SCRIPT = [
  "const fs=require('fs'),cp=require('child_process')",
  'const [pid,marker,history,max,windowMs,delay,cmd]=process.argv.slice(1)',
  'const alive=()=>{try{process.kill(+pid,0);return true}catch(e){return e.code==="EPERM"}}',
  'const t=setInterval(()=>{',
  '  if(alive())return;clearInterval(t)',
  '  if(fs.existsSync(marker)){try{fs.unlinkSync(marker)}catch{}return}',
  '  let h=[];try{h=JSON.parse(fs.readFileSync(history,"utf8"))}catch{}',
  '  const now=Date.now();h=h.filter(x=>now-x<+windowMs)',
  '  if(h.length>=+max)return',
  '  try{fs.writeFileSync(history,JSON.stringify([...h,now]))}catch{}',
  '  const env={...process.env};for(const k of ' + JSON.stringify(NOT_INHERITED) + ')delete env[k]',
  '  setTimeout(()=>{const c=cp.spawn(cmd,[],{detached:true,stdio:"ignore",env});c.on("error",()=>{});c.unref()},+delay)',
  '},1000)'
].join('\n')

/** Conta uma reabertura automática; false = já houve demais na janela (não reabrir). */
export function allowAutoRestart(dir: string, now = Date.now()): boolean {
  const file = join(dir, WATCHDOG_DIR, HISTORY_FILE)
  let history: number[] = []
  try {
    history = (JSON.parse(readFileSync(file, 'utf8')) as number[]).filter((at) => now - at < RESTART_WINDOW_MS)
  } catch {
    /* sem histórico ainda */
  }
  if (history.length >= MAX_AUTO_RESTARTS) return false
  try {
    mkdirSync(join(dir, WATCHDOG_DIR), { recursive: true })
    writeFileSync(file, JSON.stringify([...history, now]), 'utf8')
  } catch {
    /* sem gravar o histórico o limite não vale, mas reabrir ainda é melhor que ficar fechado */
  }
  return true
}

export interface CrashWatchdogOptions {
  /** `app.getPath('userData')`. */
  dir: string
  pid: number
  /** O que o vigia executa para reabrir o app. */
  launch: string
  /** Node a usar (no app, o próprio executável do Electron em modo Node). */
  nodePath?: string
}

/** Solta o vigia e liga o marcador de saída normal. Devolve quem marca a saída como normal. Nunca lança. */
export function armCrashWatchdog(opts: CrashWatchdogOptions): () => void {
  const dir = join(opts.dir, WATCHDOG_DIR)
  const marker = join(dir, `clean-${opts.pid}`)
  const markClean = (): void => {
    try {
      writeFileSync(marker, '')
    } catch {
      /* sem marcador o vigia reabre o app: pior caso, uma reabertura a mais */
    }
  }
  try {
    mkdirSync(dir, { recursive: true })
    try {
      unlinkSync(marker) // pid reaproveitado de uma vida anterior
    } catch {
      /* normal: não existe */
    }
    const child = spawn(
      opts.nodePath ?? process.execPath,
      ['-e', WATCHDOG_SCRIPT, String(opts.pid), marker, join(dir, HISTORY_FILE), String(MAX_AUTO_RESTARTS), String(RESTART_WINDOW_MS), String(RELAUNCH_DELAY_MS), opts.launch],
      { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }
    )
    child.on('error', (error) => console.warn('[vigia] não iniciou:', error))
    child.unref()
  } catch (error) {
    console.warn('[vigia] não iniciou:', error)
    return markClean
  }
  process.on('exit', markClean)
  return markClean
}
