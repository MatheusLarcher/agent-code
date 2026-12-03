import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { childEnv, pgExe } from '../persistence/localPostgres'
import { PgToolAbortedError, pgToolFailure } from '../persistence/backup/pgTools'

/**
 * A impressão digital do CONTEÚDO de um dump: igual enquanto os dados não
 * mudam, mesmo que o arquivo do pg_dump mude (ele carrega a data no cabeçalho).
 *
 * O `pg_restore --data-only --file=-` reescreve o dump como texto, sem precisar
 * de banco. Desse texto entram no hash os blocos `COPY … FROM stdin` das
 * tabelas do arquivo, linha a linha; ficam de fora:
 * - os comentários (`--`, onde vão as versões) e o `\restrict <chave sorteada>`
 *   que o PostgreSQL 17.6+ põe em toda saída de texto;
 * - as tabelas de apoio (`installations` muda a cada abertura do app e não é
 *   dado do usuário);
 * - o valor das sequências (`setval`): anda junto com as linhas, que já entram.
 */
export class DumpContentHasher {
  private readonly hash = createHash('sha256')
  /** Pedaços de uma linha que ainda não terminou (uma linha do COPY pode ter megabytes). */
  private pieces: Buffer[] = []
  private mode: 'sql' | 'copy' | 'copy-fora' = 'sql'

  constructor(private readonly skipTables: ReadonlySet<string> = new Set()) {}

  update(chunk: Buffer): void {
    let start = 0
    for (;;) {
      const end = chunk.indexOf(10, start)
      if (end === -1) break
      const tail = chunk.subarray(start, end)
      this.line(this.pieces.length ? Buffer.concat([...this.pieces, tail]) : tail)
      this.pieces = []
      start = end + 1
    }
    if (start < chunk.length) this.pieces.push(chunk.subarray(start))
  }

  digest(): string {
    if (this.pieces.length) this.line(Buffer.concat(this.pieces))
    this.pieces = []
    return this.hash.digest('hex')
  }

  private line(raw: Buffer): void {
    // No Windows a saída em texto ganha `\r`; os dados do COPY nunca têm `\r` cru (vai escapado).
    const line = raw.length && raw[raw.length - 1] === 13 ? raw.subarray(0, -1) : raw
    if (this.mode !== 'sql') {
      const end = line.length === 2 && line[0] === 92 && line[1] === 46 // `\.` fecha o bloco
      if (this.mode === 'copy') this.add(line)
      if (end) this.mode = 'sql'
      return
    }
    if (!line.length || (line[0] === 45 && line[1] === 45)) return
    const text = line.toString('utf8')
    if (/^\\(?:un)?restrict\b/.test(text) || /^SELECT pg_catalog\.setval\(/.test(text)) return
    const copy = /^COPY (.+?) (?:\(.*\) )?FROM stdin;$/.exec(text)
    if (!copy) return this.add(line)
    const table = copy[1].replace(/^public\./, '').replace(/^"(.*)"$/, '$1')
    this.mode = this.skipTables.has(table) ? 'copy-fora' : 'copy'
    if (this.mode === 'copy') this.add(line)
  }

  private add(line: Buffer): void {
    this.hash.update(line)
    this.hash.update('\n')
  }
}

/** Roda o `pg_restore --data-only` sobre o dump e devolve o hash do conteúdo. */
export function hashDumpContent(binDir: string, dumpFile: string, skipTables: ReadonlySet<string>, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new PgToolAbortedError())
    const hasher = new DumpContentHasher(skipTables)
    const child = spawn(pgExe(binDir, 'pg_restore'), ['--data-only', '--file=-', dumpFile], {
      windowsHide: true,
      env: childEnv(),
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-16_384)
    })
    child.stdout.on('data', (chunk: Buffer) => hasher.update(chunk))
    const abort = (): void => {
      child.kill()
    }
    signal?.addEventListener('abort', abort, { once: true })
    child.once('error', (error) => {
      signal?.removeEventListener('abort', abort)
      reject(error)
    })
    child.once('close', (code) => {
      signal?.removeEventListener('abort', abort)
      if (signal?.aborted) return reject(new PgToolAbortedError())
      if (code !== 0) return reject(pgToolFailure('pg_restore', { code, stderr }))
      resolve(hasher.digest())
    })
  })
}
