import { safeStorage } from 'electron'
import { z } from 'zod'
import { readPersistedKv, writePersistedKv } from '../persistence/kvFacade'
import { githubUserSchema } from './deviceFlow'
import { segredosForaDoChaveiro } from '../servico/linuxSegredosApp'

export const GITHUB_AUTH_KEY = 'agentcode.github-auth.v1'
export interface GithubAuth { token: string; login: string; id: number }
export interface Codec { available(): boolean; encrypt(text: string): string; decrypt(base64: string): string }
export interface AuthStoreDeps {
  read(key: string): Promise<string | null>
  write(key: string, value: string): Promise<void>
  codec: Codec
}
const authSchema = githubUserSchema.extend({ token: z.string().min(1).max(2048).regex(/^[A-Za-z0-9_.-]+$/) })
const wrapperSchema = z.object({ enc: z.string().min(1).max(16384).regex(/^[A-Za-z0-9+/]+={0,2}$/) })
/** Também guarda a credencial do suporte remoto (suporteRemoto/credencial.ts). */
export const electronCodec: Codec = {
  available: () => safeStorage.isEncryptionAvailable() &&
    // Linux sem chaveiro não guarda o token — a não ser no modo serviço, que escolheu isso.
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend?.() !== 'basic_text' || segredosForaDoChaveiro()),
  encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
  decrypt: (b64) => safeStorage.decryptString(Buffer.from(b64, 'base64'))
}
const defaultDeps: AuthStoreDeps = { read: readPersistedKv, write: writePersistedKv, codec: electronCodec }
interface State { cache: GithubAuth | null | undefined; queue: Promise<unknown> }
let stores = new WeakMap<AuthStoreDeps, State>()
function serialized<T>(deps: AuthStoreDeps, action: (state: State) => Promise<T>): Promise<T> {
  let state = stores.get(deps)
  if (!state) { state = { cache: undefined, queue: Promise.resolve() }; stores.set(deps, state) }
  const current = state
  const result = current.queue.then(() => action(current))
  current.queue = result.catch(() => undefined)
  return result
}
/** Leituras e escritas ordenadas: uma leitura antiga nunca repõe o cache após sair. */
export function loadGithubAuth(deps: AuthStoreDeps = defaultDeps): Promise<GithubAuth | null> {
  return serialized(deps, async (state) => {
    if (!deps.codec.available()) { state.cache = undefined; return null }
    if (state.cache !== undefined) return state.cache ? { ...state.cache } : null
    let raw: string | null
    try { raw = await deps.read(GITHUB_AUTH_KEY) } catch { return null } // erro transitório não envenena o cache
    if (!raw) { state.cache = null; return null }
    try {
      const wrapper = wrapperSchema.parse(JSON.parse(raw))
      const parsed = authSchema.parse(JSON.parse(deps.codec.decrypt(wrapper.enc)))
      state.cache = parsed
      return { ...parsed }
    } catch {
      state.cache = null // chave indecifrável: desconectado, nunca texto puro
      return null
    }
  })
}
export function saveGithubAuth(auth: GithubAuth, deps: AuthStoreDeps = defaultDeps): Promise<void> {
  return serialized(deps, async (state) => {
    const parsed = authSchema.safeParse(auth)
    if (!parsed.success) throw new Error('Conta do GitHub inválida.')
    if (!deps.codec.available()) throw new Error('A proteção de segredos do sistema não está disponível.')
    try {
      await deps.write(GITHUB_AUTH_KEY, JSON.stringify({ enc: deps.codec.encrypt(JSON.stringify(parsed.data)) }))
      state.cache = parsed.data
    } catch { throw new Error('Não deu para guardar a conexão com segurança.') }
  })
}
export function clearGithubAuth(deps: AuthStoreDeps = defaultDeps): Promise<void> {
  return serialized(deps, async (state) => {
    try { await deps.write(GITHUB_AUTH_KEY, '') } catch { throw new Error('Não deu para apagar a conexão com segurança.') }
    // Só anuncia desconexão quando o disco confirma; em falha mantém a conta
    // anterior (ou permite relê-la se o cache ainda não foi carregado).
    state.cache = null
  })
}
export function __resetGithubAuthCache(): void { stores = new WeakMap() }
