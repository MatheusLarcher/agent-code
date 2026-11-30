import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getSessionInfo, getSessionMessages, importSessionToStore, type SessionKey, type SessionStore, type SessionStoreEntry } from '@anthropic-ai/claude-agent-sdk'
import type { PersistenceRepository } from './persistence/types'
import { hashJson, normalizeJson } from './persistence/hashes'
import { loadOnce } from './persistence/mirrorReplay'

/** 'ready': a sessão pode ser retomada (já estava pronta ou passou na verificação).
 *  'missing': não há transcript em lugar nenhum (nem no disco, nem no Postgres) —
 *  quem chama começa uma sessão nova em vez de travar a conversa. Qualquer outra
 *  falha (armazenamento, leitura, marcação) continua lançando. */
export async function prepareSessionResume(
  repository: PersistenceRepository,
  convId: string,
  cwd: string,
  sessionId: string
): Promise<'ready' | 'missing'> {
  if (await repository.sessionResumeReady(convId, sessionId)) return 'ready'
  const store = repository.createSessionStore(convId)
  await importSessionToStore(sessionId, store, { dir: cwd, includeSubagents: true }).catch(() => undefined)
  // Depois da importação: as três leituras abaixo dividem UM download da sessão (loadOnce).
  const reader = loadOnce(store)
  const [info, entries] = await Promise.all([
    getSessionInfo(sessionId, { dir: cwd, sessionStore: reader }),
    reader.load({ projectKey: convId, sessionId })
  ])
  if (!info || !entries?.length) return 'missing'
  const verifiedHash = hashJson(normalizeJson(entries))
  await getSessionMessages(sessionId, { dir: cwd, sessionStore: reader })
  await repository.markSessionResumeReady(convId, sessionId, true, verifiedHash)
  return 'ready'
}

/**
 * Retomada de conversa numa conta Claude EXTRA no macOS (D76). Com `sessionStore` + `resume`, o
 * SDK copia a sessão para uma pasta temporária e leva junto o login lido de
 * `<CLAUDE_CONFIG_DIR>/.credentials.json` — mas no macOS o login das contas extras mora no
 * Chaveiro (só o da máquina tem a leitura do Chaveiro no SDK): a pasta temporária sai sem login
 * e o CLI responde "Not logged in". Aqui a sessão do banco é gravada na pasta DA CONTA (onde o
 * login funciona) e o `load` devolve vazio: o SDK não cria a pasta temporária, o CLI retoma do
 * arquivo local e o `append` continua espelhando no banco como sempre.
 */
export function retomarNaPastaDaConta(
  store: SessionStore,
  configDir: string | undefined,
  plataforma: NodeJS.Platform = process.platform
): SessionStore {
  if (!configDir || plataforma !== 'darwin') return store
  return new Proxy(store, {
    get(alvo, prop, receptor) {
      if (prop !== 'load') {
        const v = Reflect.get(alvo, prop, receptor) as unknown
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(alvo) : v
      }
      return async (key: SessionKey): Promise<SessionStoreEntry[] | null> => {
        const entries = await alvo.load(key)
        // Subagente (subpath) ou nada no banco: segue o caminho normal do SDK.
        if (!entries?.length || key.subpath) return entries
        const pasta = join(configDir, 'projects', key.projectKey)
        await mkdir(pasta, { recursive: true, mode: 0o700 })
        await writeFile(join(pasta, `${key.sessionId}.jsonl`), entries.map((e) => JSON.stringify(e)).join('\n') + '\n', { mode: 0o600 })
        return []
      }
    }
  })
}
