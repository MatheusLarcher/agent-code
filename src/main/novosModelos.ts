/**
 * Aviso de modelos novos: consulta a lista oficial de modelos da Anthropic
 * (leitura, não gasta cota) com o token OAuth da conta Claude e devolve os que
 * saíram depois do mais novo que o app conhece. O token nunca sai daqui.
 */
import { readFile as fsReadFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { IpcMain } from 'electron'
import { z } from 'zod'
import { CLAUDE_MODELS, CONTEXT_LIMITS, MODEL_EFFORT, RETIRED_MODEL_REPLACEMENTS } from '../shared/ipc'
import { NOVOS_MODELOS_CHANNEL, type ModeloNovo } from '../shared/novosModelos'

const MODELS_URL = 'https://api.anthropic.com/v1/models?limit=1000'
const TIMEOUT_MS = 15_000

export interface NovosModelosDeps {
  /** Pasta de configuração da conta (onde fica .credentials.json). */
  configDir: () => Promise<string> | string
  fetch?: typeof fetch
  readFile?: (path: string) => Promise<string>
  now?: () => number
  log?: (msg: string) => void
}

const RespostaSchema = z.object({
  data: z.array(z.object({ id: z.string(), display_name: z.string(), created_at: z.string() }))
})
export type ModeloListado = z.infer<typeof RespostaSchema>['data'][number]

/** O accessToken da assinatura; ausente, ilegível ou expirado = null. */
export async function lerToken(configDir: string, readFile: (p: string) => Promise<string>, now: number): Promise<string | null> {
  try {
    const oauth = (JSON.parse(await readFile(join(configDir, '.credentials.json'))) as { claudeAiOauth?: { accessToken?: unknown; expiresAt?: unknown } })
      ?.claudeAiOauth
    if (typeof oauth?.accessToken !== 'string' || !oauth.accessToken) return null
    if (typeof oauth.expiresAt === 'number' && oauth.expiresAt <= now) return null
    return oauth.accessToken
  } catch {
    return null
  }
}

/** GET /v1/models. Lança em erro HTTP, rede, timeout ou formato inesperado. */
export async function listarModelos(token: string, fetchFn: typeof fetch): Promise<ModeloListado[]> {
  const res = await fetchFn(MODELS_URL, {
    headers: { authorization: `Bearer ${token}`, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'oauth-2025-04-20' },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return RespostaSchema.parse(await res.json()).data
}

/** Todos os ids de modelo que o app já conhece. */
export function idsConhecidos(): Set<string> {
  return new Set([
    ...Object.keys(MODEL_EFFORT),
    ...Object.keys(CONTEXT_LIMITS),
    ...CLAUDE_MODELS.map((m) => m.id),
    ...Object.keys(RETIRED_MODEL_REPLACEMENTS),
    ...Object.values(RETIRED_MODEL_REPLACEMENTS)
  ])
}

/** Novo = id desconhecido E lançado depois do conhecido mais novo da lista. Do mais novo ao mais antigo. */
export function modelosNovos(listados: readonly ModeloListado[], conhecidos: ReadonlySet<string>): ModeloNovo[] {
  const comData = listados.map((m) => ({ m, t: Date.parse(m.created_at) })).filter((x) => !Number.isNaN(x.t))
  const marco = Math.max(...comData.filter((x) => conhecidos.has(x.m.id)).map((x) => x.t))
  if (!Number.isFinite(marco)) return []
  return comData
    .filter((x) => !conhecidos.has(x.m.id) && x.t > marco)
    .sort((a, b) => b.t - a.t)
    .map(({ m }) => ({ id: m.id, nome: m.display_name, lancadoEm: m.created_at }))
}

/** Nunca lança: sem login, 401, rede ou resposta inválida = []. */
export async function buscarNovosModelos(deps: NovosModelosDeps): Promise<ModeloNovo[]> {
  const log = deps.log ?? ((msg: string) => console.warn(msg))
  try {
    const token = await lerToken(await deps.configDir(), deps.readFile ?? ((p) => fsReadFile(p, 'utf8')), (deps.now ?? Date.now)())
    if (!token) return []
    return modelosNovos(await listarModelos(token, deps.fetch ?? fetch), idsConhecidos())
  } catch (e) {
    log(`[novos-modelos] falhou: ${e instanceof Error ? e.message.slice(0, 200) : 'erro'}`)
    return []
  }
}

export function registrarNovosModelos(ipcMain: IpcMain, deps: NovosModelosDeps): void {
  ipcMain.handle(NOVOS_MODELOS_CHANNEL, () => buscarNovosModelos(deps))
}
