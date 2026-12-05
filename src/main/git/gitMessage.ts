import { query, type Options, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { scanSecrets } from '../memory/secretScan'
import { runGit, type GitRunner } from '../po/poGit'
import { TITLE_MODEL } from '../titles/conversationTitle'
import { isSecretFileName } from './gitBarrier'
import { cleanCommitMessage } from './gitSave'
import { readRepo } from './gitState'

/**
 * A descrição do salvamento sugerida pelo modelo (card requisito-mensagem-sugerida),
 * no molde de titles/conversationTitle.ts: uma chamada, claude-haiku-5-5, sem
 * ferramentas, sessão efêmera, tempo curto, nunca lança (falha → null e a tela
 * fica com a mensagem determinística).
 *
 * Entrada: nomes dos arquivos + `diff --stat` + um trecho do diff, com todo
 * valor que parece segredo trocado por "[removido]" antes de sair daqui.
 * Arquivo barrado pelo nome nem entra.
 */

export const COMMIT_MESSAGE_TIMEOUT_MS = 12_000
export const COMMIT_DIFF_MAX_CHARS = 6000
export const COMMIT_MESSAGE_MAX_CHARS = 100

export const COMMIT_SYSTEM_PROMPT = [
  'Você escreve a descrição de um salvamento (commit) num app para quem não programa.',
  'Leia a lista de arquivos e o trecho das mudanças e responda APENAS com uma frase curta em português do Brasil',
  `que diga o que foi feito, começando por um verbo no presente (ex.: "Mostra…", "Corrige…", "Adiciona…"),`,
  `com no máximo ${COMMIT_MESSAGE_MAX_CHARS} caracteres, sem aspas, sem ponto final, sem emoji e sem prefixo.`,
  'Nunca escreva Co-Authored-By nem assinatura.'
].join(' ')

export type CommitMessageQuery = (args: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => AsyncIterable<unknown>

export interface CommitMessageDeps {
  run?: GitRunner
  query?: CommitMessageQuery
  timeoutMs?: number
  env?: NodeJS.ProcessEnv
}

/** Troca todo valor que parece segredo por "[removido]". */
export function redactForModel(text: string): string {
  let out = text
  for (const match of scanSecrets(text).sort((a, b) => b.value.length - a.value.length)) {
    out = out.split(match.value).join('[removido]')
  }
  return out
}

export function sanitizeCommitMessage(raw: string): string | null {
  const line = cleanCommitMessage(raw).split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? ''
  const text = line
    .replace(/^[-•*#\s]+/, '')
    .replace(/^(?:mensagem|descri[çc][ãa]o|commit)\s*:\s*/i, '')
    .replace(/["“”«»`]/g, '')
    .replace(/[\s.。…]+$/u, '')
    .trim()
  return text ? text.slice(0, COMMIT_MESSAGE_MAX_CHARS).trim() : null
}

/** O que vai para o modelo (já sem segredo). */
export async function buildCommitPrompt(cwd: string, files: readonly string[], run: GitRunner = runGit): Promise<string | null> {
  const snap = await readRepo(cwd, run)
  if (!('state' in snap)) return null
  const changed = new Set(snap.files.map((f) => f.path))
  const chosen = files.filter((f) => changed.has(f) && !isSecretFileName(f))
  if (!chosen.length) return null
  const root = snap.state.root
  const opts = { env: { GIT_LITERAL_PATHSPECS: '1' } }
  const base = snap.state.hasCommits ? ['diff', 'HEAD'] : ['diff', '--cached']
  const [stat, diff] = await Promise.all([
    run(root, [...base, '--stat', '--no-color', '--', ...chosen.slice(0, 200)], opts).catch(() => ''),
    run(root, [...base, '--no-color', '--no-ext-diff', '--no-textconv', '--unified=1', '--', ...chosen.slice(0, 200)], {
      ...opts,
      maxBuffer: 16 * 1024 * 1024
    }).catch(() => '')
  ])
  return redactForModel(
    [
      `Arquivos (${chosen.length}):`,
      ...chosen.slice(0, 60).map((f) => `- ${f}`),
      '',
      'Resumo (diff --stat):',
      stat.trim() || '(arquivos novos)',
      '',
      'Trecho das mudanças:',
      diff.slice(0, COMMIT_DIFF_MAX_CHARS) || '(sem trecho)'
    ].join('\n')
  )
}

async function* single(text: string): AsyncIterable<SDKUserMessage> {
  yield {
    type: 'user',
    message: { role: 'user', content: [{ type: 'text', text }] },
    parent_tool_use_id: null
  } as SDKUserMessage
}

async function ask(text: string, run: CommitMessageQuery, abortController: AbortController, env?: NodeJS.ProcessEnv): Promise<string | null> {
  const options: Options = {
    model: TITLE_MODEL,
    systemPrompt: COMMIT_SYSTEM_PROMPT,
    thinking: { type: 'disabled' },
    executable: 'node',
    tools: [],
    maxTurns: 1,
    includePartialMessages: false,
    permissionMode: 'bypassPermissions',
    persistSession: false,
    settings: { autoMemoryEnabled: false },
    abortController,
    ...(env ? { env } : {})
  }
  let out = ''
  for await (const message of run({ prompt: single(text), options })) {
    const m = message as { type?: unknown; error?: unknown; is_error?: unknown; message?: { content?: Array<{ type: string; text?: string }> } }
    if (m.type === 'assistant' && m.error) return null
    if (m.type === 'result' && m.is_error === true) return null
    if (m.type !== 'assistant') continue
    for (const block of m.message?.content ?? []) if (block.type === 'text' && typeof block.text === 'string') out += block.text
  }
  return sanitizeCommitMessage(out)
}

export async function suggestCommitMessage(cwd: string, files: readonly string[], deps: CommitMessageDeps = {}): Promise<string | null> {
  const abortController = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      abortController.abort()
      resolve(null)
    }, deps.timeoutMs ?? COMMIT_MESSAGE_TIMEOUT_MS)
  })
  try {
    const work = (async () => {
      const prompt = await buildCommitPrompt(cwd, files, deps.run ?? runGit)
      if (!prompt) return null
      return ask(prompt, deps.query ?? (query as CommitMessageQuery), abortController, deps.env)
    })()
    return await Promise.race([work, timeout])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
