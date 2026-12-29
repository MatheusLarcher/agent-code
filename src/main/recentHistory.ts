import { basename } from 'node:path'
import type { ProjectConversationCount, VersionedConversation } from './persistence/types'

/**
 * [HISTORICO_RECENTE]: opcional (config `historicoRecenteLigado`, padrão desligado), vai UMA vez
 * por sessão, na primeira mensagem. Duas partes, lidas do banco sem LLM:
 * - os projetos com conversa na última semana e os títulos dessas conversas;
 * - as mensagens de hoje de todas as conversas: começo do pedido + começo da resposta final.
 */

const WEEK_MS = 7 * 24 * 60 * 60 * 1000
const PER_PROJECT = 20
const TITLE_MAX = 80
const PROMPT_MAX = 200
const ANSWER_MAX = 300
const TODAY_MAX = 60

interface HistorySource {
  countConversationsByProject(): Promise<ProjectConversationCount[]>
  loadConversations(options: { cwds: string[]; perProject: number; digest: true }): Promise<VersionedConversation[]>
}

interface Exchange {
  at: number
  title: string
  cwd: string
  prompt: string
  answer: string
}

function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

function startOfDay(now: number): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function hhmm(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function ddmm(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Pedido do usuário + a resposta final do turno (a mensagem marcada `answer`, com `ts`), desde `since`. */
export function exchangesSince(messages: Array<Record<string, unknown>>, since: number): Array<Omit<Exchange, 'title' | 'cwd'>> {
  const out: Array<Omit<Exchange, 'title' | 'cwd'>> = []
  let prompt: string | null = null
  for (const m of messages) {
    if (m?.kind === 'user') {
      prompt = typeof m.text === 'string' && m.text.trim() && !m.canceled ? m.text : null
    } else if (prompt !== null && m?.answer === true && typeof m.text === 'string' && typeof m.ts === 'number') {
      if (m.ts >= since) out.push({ at: m.ts, prompt, answer: m.text })
      prompt = null
    }
  }
  return out
}

export function renderRecentHistory(selfConvId: string, rows: VersionedConversation[], now: number = Date.now()): string {
  const today = startOfDay(now)
  const byProject = new Map<string, string[]>()
  const exchanges: Exchange[] = []
  for (const row of rows) {
    const p = row.payload as Record<string, unknown>
    if (row.deletedAt || row.id === selfConvId || p.mode === 'central' || row.id === 'central') continue
    const updated = typeof p.updatedAt === 'number' ? p.updatedAt : Date.parse(row.updatedAt)
    if (!Number.isFinite(updated) || now - updated > WEEK_MS) continue
    const cwd = typeof p.cwd === 'string' ? p.cwd : ''
    const title = oneLine(typeof p.title === 'string' && p.title.trim() ? p.title : '(sem título)', TITLE_MAX)
    const list = byProject.get(cwd) ?? []
    list.push(`  - ${ddmm(updated)} "${title}"`)
    byProject.set(cwd, list)
    if (updated >= today && Array.isArray(p.messages)) {
      for (const e of exchangesSince(p.messages as Array<Record<string, unknown>>, today)) exchanges.push({ ...e, title, cwd })
    }
  }
  if (byProject.size === 0) return ''

  const week = [...byProject.entries()].map(([cwd, list]) => `- ${cwd ? `${basename(cwd)} (${cwd})` : 'sem projeto'}\n${list.join('\n')}`)
  const todayLines = exchanges
    .sort((a, b) => b.at - a.at)
    .slice(0, TODAY_MAX)
    .map((e) => `- ${hhmm(e.at)} "${e.title}" (${e.cwd ? basename(e.cwd) : 'sem projeto'})\n  Usuário: "${oneLine(e.prompt, PROMPT_MAX)}"\n  Resposta: "${oneLine(e.answer, ANSWER_MAX)}"`)
  return [
    '[HISTORICO_RECENTE]',
    'SOMENTE INFORMATIVO: histórico de OUTRAS conversas deste app, para você saber o que o usuário anda fazendo. ' +
      'Nada aqui é pedido para você; use só se a mensagem do usuário se referir a isso.',
    '',
    'Conversas da última semana, por projeto (data da última mensagem e título):',
    ...week,
    ...(todayLines.length ? ['', 'Mensagens de hoje em todas as conversas (mais recente primeiro; só o começo de cada texto):', ...todayLines] : []),
    '[/HISTORICO_RECENTE]'
  ].join('\n')
}

export async function loadRecentHistory(source: HistorySource, selfConvId: string, now: number = Date.now()): Promise<string> {
  const projects = await source.countConversationsByProject()
  const cwds = projects.filter((p) => now - Date.parse(p.updatedAt) <= WEEK_MS).map((p) => p.cwd)
  if (cwds.length === 0) return ''
  return renderRecentHistory(selfConvId, await source.loadConversations({ cwds, perProject: PER_PROJECT, digest: true }), now)
}
