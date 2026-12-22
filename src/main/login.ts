// Drives the Claude Code OAuth login WITHOUT the user typing /login, by spawning
// the CLI's own `claude auth login` subcommand. (The headless SDK query() loop runs
// in --print mode and can't perform the interactive OAuth flow — that's why the old
// approach never opened a browser.) The CLI opens the system browser and runs a
// localhost loopback to capture the code. The URL it PRINTS is another one (it ends
// on the "Código de autenticação" page): opening it too gave the user two tabs, so
// it only goes to the screen, as the link for when the browser didn't open.
// Completion is confirmed via `auth status` (creds may land in the keychain, not a
// file), so the chat session then starts already authenticated.
// When the browser lands on the "Código de autenticação" page instead of the
// loopback, the user pastes that code in the app: it goes to the CLI's own
// "Paste code here" prompt (stdin). Both paths stay open at the same time.
import { spawn, type ChildProcess } from 'node:child_process'
import { homedir } from 'node:os'
import { envForConfigDir, isAuthenticated } from './auth'
import { claudeCliPath } from './claudeCli'
import type { ClaudeLoginCodeResult, ClaudeLoginState } from '../shared/claudeLogin'

const URL_RE = /(https?:\/\/[^\s"')]+)/gi
const LOGIN_TIMEOUT_MS = 180_000 // 3 min for the user to authenticate in the browser
/** Código da página "Cole isso em Claude Code": `<code>#<state>`, sem espaços. */
const CODE_RE = /^[A-Za-z0-9_\-.~]+#[A-Za-z0-9_\-.~]+$/
/** E-mail que pode ir como argumento do CLI (nunca começa com `-`). */
const EMAIL_RE = /^[^\s@-][^\s@]*@[^\s@]+$/

export type { ClaudeLoginState }
let stateListener: ((state: ClaudeLoginState) => void) | null = null
/** Quem mostra na tela o login em andamento (o campo para colar o código). */
export function onClaudeLoginState(listener: (state: ClaudeLoginState) => void): void {
  stateListener = listener
}
const emitState = (state: ClaudeLoginState): void => {
  try { stateListener?.(state) } catch { /* a tela nunca derruba o login */ }
}
/** Escreve no prompt do CLI em andamento; null = nenhum login esperando código. */
let writeCode: ((code: string) => boolean) | null = null

/** Link reserva do login em andamento (o que o CLI imprime). */
let fallbackUrl: string | undefined

/** Login em andamento agora (para a tela que montou depois do início). */
export function claudeLoginState(): ClaudeLoginState {
  return { active: writeCode !== null, ...(fallbackUrl ? { url: fallbackUrl } : {}) }
}
/** Entrega ao CLI o código colado. O código nunca vai para log. */
export function submitClaudeLoginCode(raw: unknown): ClaudeLoginCodeResult {
  if (typeof raw !== 'string' || raw.length > 4096) return { ok: false, reason: 'invalid' }
  const code = raw.replace(/\s+/g, '')
  if (code.length < 20 || code.length > 2048 || !CODE_RE.test(code)) return { ok: false, reason: 'invalid' }
  if (!writeCode) return { ok: false, reason: 'no-login' }
  return writeCode(code) ? { ok: true } : { ok: false, reason: 'no-login' }
}

// Only one interactive login runs at a time — concurrent "Conectar" clicks (or
// multiple conversations connecting at once) share the same in-flight attempt
// instead of spawning several `auth login` processes.
let inFlight: Promise<boolean> | null = null
// Pasta de login do login em andamento (undefined = a da máquina). Um pedido
// para OUTRA conta não pode "entrar" no login em andamento: ele logaria a pasta errada.
let inFlightDir: string | undefined

/** True while an interactive login runs for a different login folder. */
export function claudeLoginBusyFor(configDir?: string): boolean {
  return inFlight !== null && inFlightDir !== configDir
}

/**
 * Run the login flow (the CLI itself opens the SYSTEM browser).
 * `log` receives diagnostic lines. Resolves true once the CLI reports a login.
 * `configDir` logs in one Claude account's own folder (CLAUDE_CONFIG_DIR);
 * without it, the machine's login — as before multiple accounts existed.
 * `email` comes pre-filled on the login page (renewing a known account).
 */
/** Encerra o login em andamento (o processo do CLI) e o resolve como `false`. */
let cancelCurrent: (() => void) | null = null
export function cancelClaudeLogin(): boolean {
  if (!cancelCurrent) return false
  cancelCurrent()
  return true
}

export function runClaudeLogin(
  log: (line: string) => void,
  configDir?: string,
  email?: string | null
): Promise<boolean> {
  if (inFlight) {
    if (inFlightDir !== configDir) {
      log('another account login is in progress — refusing')
      return Promise.resolve(false)
    }
    log('login already in progress — joining it')
    return inFlight
  }
  inFlightDir = configDir
  inFlight = doLogin(log, configDir, email).finally(() => {
    inFlight = null
    inFlightDir = undefined
  })
  return inFlight
}

async function doLogin(log: (line: string) => void, configDir?: string, email?: string | null): Promise<boolean> {
  const loggedIn = (): Promise<boolean> => isAuthenticated(configDir)
  // auth status only describes saved credentials; it can remain loggedIn:true
  // after OAuth has expired or been revoked. An explicit login must always
  // start OAuth, and old credentials must never complete the new attempt.

  let cli: string
  try {
    cli = claudeCliPath()
  } catch (err) {
    log(`cannot find Claude CLI: ${String(err)}`)
    return false
  }

  log(`spawning: ${cli} auth login --claudeai`)
  return await new Promise<boolean>((resolve) => {
    let child: ChildProcess
    try {
      // stdin aberto: o loopback continua valendo e, se o navegador mostrar o
      // código, o que o usuário colar no app vai para o "Paste code here" do CLI.
      child = spawn(cli, ['auth', 'login', '--claudeai', ...(email && EMAIL_RE.test(email) ? ['--email', email] : [])], {
        cwd: homedir(),
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: envForConfigDir(configDir)
      })
    } catch (err) {
      log(`spawn threw: ${String(err)}`)
      resolve(false)
      return
    }

    let done = false
    let checking = false
    let codeSent = false
    let codeRejected = false
    child.stdin?.on('error', () => undefined) // EPIPE se o CLI já saiu
    writeCode = (code) => {
      if (done || !child.stdin || child.stdin.destroyed || !child.stdin.writable) return false
      codeSent = true
      codeRejected = false
      log('código de autenticação colado pelo usuário: enviado ao CLI')
      child.stdin.write(`${code}\n`)
      return true
    }
    emitState({ active: true })

    const finish = (ok: boolean): void => {
      if (done) return
      done = true
      cancelCurrent = null
      writeCode = null
      fallbackUrl = undefined
      clearTimeout(timer)
      emitState({ active: false, ...(!ok && codeRejected ? { codeRejected: true } : {}) })
      try {
        child.kill()
      } catch {
        /* already exited */
      }
      resolve(ok)
    }

    cancelCurrent = () => {
      log('login cancelado pelo usuário')
      finish(false)
    }

    // Only check after this login reports success, never poll the old login.
    const checkStatus = (): void => {
      if (checking || done) return
      checking = true
      void loggedIn().then((ok) => {
        checking = false
        if (ok) log('auth status: logged in')
        finish(ok)
      }).catch(() => finish(false))
    }

    const scan = (buf: Buffer): void => {
      const text = buf.toString()
      log(`out: ${text.replace(/\s+/g, ' ').trim().slice(0, 300)}`)
      // Never open it here: the CLI already opened the browser (see the header).
      if (!done && !fallbackUrl) {
        const url = (text.match(URL_RE) ?? []).find((u) => /claude\.ai|anthropic\.com|\/oauth|authorize/i.test(u))
        if (url) {
          fallbackUrl = url
          emitState(claudeLoginState())
        }
      }
      // The CLI may print "Login successful" then wait for [Enter] (which we can't
      // send headless) — so confirm via status rather than waiting for it to exit.
      if (codeSent && /wasn't accepted|couldn.t log in|invalid code/i.test(text)) codeRejected = true
      if (/login successful/i.test(text)) {
        log('saw "Login successful"')
        checkStatus()
      }
    }
    child.stdout?.on('data', scan)
    child.stderr?.on('data', scan)

    child.on('error', (err) => {
      log(`child error: ${String(err)}`)
      finish(false)
    })
    child.on('exit', (code) => {
      log(`child exit: ${code}`)
      if (done) return
      if (code !== 0) finish(false)
      else checkStatus()
    })

    const timer = setTimeout(() => {
      log('timeout (3 min) — giving up')
      finish(false)
    }, LOGIN_TIMEOUT_MS)
  })
}
