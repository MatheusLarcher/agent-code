/**
 * `/api/git-signals?cwd=…`: os números ●N ↑N ↓N do projeto da conversa para o
 * cabeçalho do celular, só leitura. Lê o cache do que o PC já sabe (gitStateCache);
 * não roda git nem busca no GitHub. Só responde por pastas que o PC já mostra ao
 * celular (403 no desconhecido, como /api/project-icon). Sandbox, sem leitura no PC
 * ou pasta que não é repositório: `{ signals: null }` e o celular não mostra nada.
 */
import type { ServerResponse } from 'node:http'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import type { GitSignalsResponse } from '../../shared/gitSignalTexts'
import { isSandboxProjectPath } from '../../shared/projectColor'
import { gitCacheKey, readGitSignals, type GitCacheEntry } from '../git/gitStateCache'

const Query = z.strictObject({
  cwd: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .refine((p) => isAbsolute(p) && !p.includes('\0'), 'cwd deve ser caminho absoluto')
})

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

export function serveGitSignals(
  url: URL,
  res: ServerResponse,
  knownRoots: readonly string[],
  read: (cwd: string) => GitCacheEntry | null = readGitSignals
): void {
  const parsed = Query.safeParse({ cwd: url.searchParams.get('cwd') ?? '' })
  if (!parsed.success) return json(res, 400, { error: 'cwd inválido' })
  const k = gitCacheKey(parsed.data.cwd)
  const root = knownRoots.find((r) => r && gitCacheKey(r) === k)
  if (!root) return json(res, 403, { error: 'projeto desconhecido' })
  const entry = isSandboxProjectPath(root) ? null : read(root)
  const body: GitSignalsResponse = { signals: entry ? { changed: entry.changed, ahead: entry.ahead, behind: entry.behind } : null }
  json(res, 200, body)
}
