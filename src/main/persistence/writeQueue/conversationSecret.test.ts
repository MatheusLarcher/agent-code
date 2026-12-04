// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HIDDEN_SECRET } from '../../../shared/secretTools'
import { SqliteRepository } from '../sqliteRepository'
import type { ConversationRecord } from '../types'
import { prepareConversation } from './conversationPrepare'

const NOW = Date.parse('2026-12-02T12:00:00Z')
const SEGREDO = 'valor-inventado-123'
const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

function conversa(): ConversationRecord {
  return {
    id: 'c-cofre',
    title: 'Chat',
    cwd: 'C:/proj',
    createdAt: NOW - 1_000,
    updatedAt: NOW,
    messages: [
      { kind: 'tool-use', id: 't1', name: 'mcp__2dev__cofre_time_ler', input: { credencial: 'DW' }, result: { isError: false, text: SEGREDO } },
      { kind: 'tool-use', id: 't2', name: 'mcp__memory__memory_secret_get', input: { name: 'pg' }, result: { isError: false, text: `${SEGREDO}-pessoal` } },
      // Subagente: o resultado vem aninhado.
      { kind: 'tool-use', id: 't3', name: 'Task', input: {}, subagents: [{ kind: 'tool-use', id: 't4', name: 'mcp__2dev__cofre_time_ler', input: {}, result: { isError: false, text: `${SEGREDO}-sub` } }] },
      { kind: 'tool-use', id: 't5', name: 'Read', input: { file_path: 'a.txt' }, result: { isError: false, text: 'conteúdo normal' } }
    ]
  } as unknown as ConversationRecord
}

describe('gravação da conversa: senha do cofre fora do banco local', () => {
  it('troca o resultado das ferramentas secretas e deixa o resto igual', () => {
    const prepared = prepareConversation(conversa(), 'shared', NOW)
    expect(prepared.payloadJson).not.toContain(SEGREDO)
    expect(prepared.sharedParam).not.toContain(SEGREDO)
    const payload = JSON.parse(prepared.payloadJson) as { messages: Array<{ name: string; input: unknown; result?: { text: string } }> }
    expect(payload.messages[0].result?.text).toBe(HIDDEN_SECRET)
    expect(payload.messages[1].result?.text).toBe(HIDDEN_SECRET)
    // A tela segue sabendo o que foi lido: o nome e a entrada ficam.
    expect(payload.messages[0].name).toBe('mcp__2dev__cofre_time_ler')
    expect(payload.messages[0].input).toEqual({ credencial: 'DW' })
    expect(payload.messages[3].result?.text).toBe('conteúdo normal')
  })

  it('não altera o documento em memória (o que o renderer e o modelo usam)', () => {
    const doc = conversa()
    prepareConversation(doc, 'full', NOW)
    expect(JSON.stringify(doc)).toContain(SEGREDO)
  })

  it('o arquivo do banco local não contém o valor depois de gravar', async () => {
    const cache = await mkdtemp(join(tmpdir(), 'agent-code-cofre-oculto-'))
    tempDirs.push(cache)
    const dbPath = join(cache, 'agent-code.db')
    const repository = new SqliteRepository(cache, dbPath, 'device-a')
    await repository.initialize()
    try {
      await repository.writeConversation({ id: 'c-cofre', prepared: prepareConversation(conversa(), repository.conversationHashScope, NOW) })
      const [stored] = await repository.loadConversations()
      expect(JSON.stringify(stored)).not.toContain(SEGREDO)
      expect(JSON.stringify(stored)).toContain(HIDDEN_SECRET)
    } finally {
      await repository.close()
    }
    const bytes = await readFile(dbPath)
    expect(bytes.includes(Buffer.from(SEGREDO))).toBe(false)
  })
})
