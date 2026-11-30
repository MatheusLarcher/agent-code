/**
 * Monitor de memórias no navegador do PC (CHECKLIST 4.1): o app sobe um servidor SÓ nesta máquina
 * (127.0.0.1, porta sorteada) e abre `http://127.0.0.1:<porta>/?k=<chave>` no navegador. A página é a
 * mesma tela do Monitor (entrada `monitor.html` do build), que pede os dados por aqui e recebe as
 * escolhas ao vivo por SSE.
 *
 * Segurança: só 127.0.0.1; chave aleatória de 32 bytes obrigatória (no link e depois num cookie
 * HttpOnly/SameSite=Strict, para os arquivos da página); o cabeçalho Host tem de ser 127.0.0.1 ou
 * localhost na porta certa (outro site não alcança o servidor por DNS rebinding). Só leitura.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'

export interface FontesMonitorWeb {
  /** Pasta do build da interface (tem monitor.html e assets/). */
  pastaPagina: () => string
  historico: () => unknown
  grafo: () => Promise<unknown>
  resumo: () => Promise<unknown>
  /** Assina as execuções ao vivo; devolve como cancelar. */
  ouvir: (cb: (evento: unknown) => void) => () => void
}

const TIPOS: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' }

export class MonitorWeb {
  private servidor: Server | null = null
  private porta = 0
  private readonly chave = randomBytes(32).toString('hex')

  constructor(private readonly fontes: FontesMonitorWeb) {}

  /** Sobe na primeira vez e devolve o link (com a chave). */
  async link(): Promise<string> {
    if (!this.servidor) {
      const s = createServer((req, res) => void this.atender(req, res).catch(() => this.responder(res, 500, 'erro')))
      await new Promise<void>((ok, falha) => {
        s.once('error', falha)
        s.listen(0, '127.0.0.1', () => ok())
      })
      this.servidor = s
      this.porta = (s.address() as { port: number }).port
    }
    return `http://127.0.0.1:${this.porta}/?k=${this.chave}`
  }

  fechar(): void {
    this.servidor?.close()
    this.servidor = null
  }

  private chaveValida(k: string | undefined): boolean {
    if (!k) return false
    const a = Buffer.from(k)
    const b = Buffer.from(this.chave)
    return a.length === b.length && timingSafeEqual(a, b)
  }

  private responder(res: ServerResponse, status: number, corpo: string, tipo = 'text/plain; charset=utf-8', extra: Record<string, string> = {}): void {
    res.writeHead(status, { 'Content-Type': tipo, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra })
    res.end(corpo)
  }

  private async atender(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'GET') return this.responder(res, 405, 'só leitura')
    const host = req.headers.host ?? ''
    if (host !== `127.0.0.1:${this.porta}` && host !== `localhost:${this.porta}`) return this.responder(res, 403, 'host não permitido')
    const url = new URL(req.url ?? '/', `http://${host}`)
    const cookie = /(?:^|;\s*)mm=([0-9a-f]+)/.exec(req.headers.cookie ?? '')?.[1]
    const daUrl = url.searchParams.get('k') ?? undefined
    if (!this.chaveValida(daUrl) && !this.chaveValida(cookie)) return this.responder(res, 401, 'chave inválida: abra pelo botão "Abrir no navegador" do Monitor')
    const fixarCookie = this.chaveValida(daUrl) ? { 'Set-Cookie': `mm=${this.chave}; HttpOnly; SameSite=Strict; Path=/` } : {}

    if (url.pathname === '/api/historico') return this.responder(res, 200, JSON.stringify(this.fontes.historico()), TIPOS['.json'])
    if (url.pathname === '/api/grafo') return this.responder(res, 200, JSON.stringify(await this.fontes.grafo()), TIPOS['.json'])
    if (url.pathname === '/api/resumo') return this.responder(res, 200, JSON.stringify(await this.fontes.resumo()), TIPOS['.json'])
    if (url.pathname === '/api/eventos') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
      res.write(': ok\n\n')
      const parar = this.fontes.ouvir((e) => res.write(`data: ${JSON.stringify(e)}\n\n`))
      const pulso = setInterval(() => res.write(': pulso\n\n'), 25_000)
      req.on('close', () => {
        clearInterval(pulso)
        parar()
      })
      return
    }

    // Arquivos da página: só dentro da pasta do build (nada de "../").
    const pasta = this.fontes.pastaPagina()
    const rel = url.pathname === '/' ? 'monitor.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '')
    const arquivo = normalize(join(pasta, rel))
    if (!arquivo.startsWith(normalize(pasta) + sep)) return this.responder(res, 404, 'não encontrado')
    try {
      const corpo = await readFile(arquivo)
      res.writeHead(200, { 'Content-Type': TIPOS[extname(arquivo)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...fixarCookie })
      res.end(corpo)
    } catch {
      this.responder(res, 404, 'não encontrado')
    }
  }
}
