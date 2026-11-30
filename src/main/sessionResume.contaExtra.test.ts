// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SessionStore } from '@anthropic-ai/claude-agent-sdk'
import { retomarNaPastaDaConta } from './sessionResume'

const entradas = [{ type: 'user', uuid: 'a' }, { type: 'assistant', uuid: 'b' }]
const loja = (): SessionStore => ({ append: vi.fn(async () => undefined), load: vi.fn(async () => entradas) }) as unknown as SessionStore

describe('retomada de conta extra no macOS (D76)', () => {
  it('grava a sessão na pasta da conta e não deixa o SDK criar a pasta temporária', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'conta-'))
    const base = loja()
    const s = retomarNaPastaDaConta(base, dir, 'darwin')
    expect(await s.load({ projectKey: '-proj', sessionId: 's1' })).toEqual([])
    const linhas = readFileSync(join(dir, 'projects', '-proj', 's1.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(linhas).toEqual(entradas)
    await s.append({ projectKey: '-proj', sessionId: 's1' }, [])
    expect(base.append).toHaveBeenCalledTimes(1) // o espelho no banco continua
  })
  it('subagente, conta padrão e outros sistemas seguem o caminho normal', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'conta-'))
    expect(await retomarNaPastaDaConta(loja(), dir, 'darwin').load({ projectKey: 'p', sessionId: 's', subpath: 'subagents/x' })).toEqual(entradas)
    const base = loja()
    expect(retomarNaPastaDaConta(base, undefined, 'darwin')).toBe(base)
    expect(retomarNaPastaDaConta(base, dir, 'win32')).toBe(base)
  })
})

describe('resumo da conversa a partir da pasta da conta (D76)', () => {
  it('a loja só de leitura devolve as linhas do arquivo da conta; sem arquivo, null', async () => {
    const { writeFileSync, mkdirSync } = await import('node:fs')
    const { lojaDaPastaDaConta } = await import('./memory/conversationSeed')
    const dir = mkdtempSync(join(tmpdir(), 'conta-'))
    mkdirSync(join(dir, 'projects', 'p'), { recursive: true })
    writeFileSync(join(dir, 'projects', 'p', 's.jsonl'), '{"uuid":"a"}\nquebrada\n{"uuid":"b"}\n')
    const loja = lojaDaPastaDaConta(dir)
    expect(await loja.load({ projectKey: 'p', sessionId: 's' })).toEqual([{ uuid: 'a' }, { uuid: 'b' }])
    expect(await loja.load({ projectKey: 'p', sessionId: 'nao-existe' })).toBeNull()
  })
})
