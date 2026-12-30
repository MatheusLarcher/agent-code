// @vitest-environment node
// A regra roda sempre; a consulta em PostgreSQL real liga com AGENT_CODE_PG_INTEGRATION=1
// (ver postgresRepository.test.ts). Usa um schema temporário próprio, não o banco 'agent-code'.
import { describe, expect, it } from 'vitest'
import { Pool } from 'pg'
import { POSTGRES_MIGRATIONS } from './postgresMigrations'
import { ConversationOriginReader, originByDevices } from './postgresConversationOrigin'

const SELF = '00000000-0000-4000-8000-00000000000a'
const NOTE = '00000000-0000-4000-8000-00000000000b'
const WORK = '00000000-0000-4000-8000-00000000000c'

describe('originByDevices', () => {
  const names = new Map([[NOTE, 'Note']])
  it('decide pelas instalações que gravaram a conversa', () => {
    expect(originByDevices([SELF], SELF, false, names)).toBeNull()
    expect(originByDevices([NOTE], SELF, false, names)).toBe('Note')
    expect(originByDevices([WORK], SELF, false, names)).toBe('')
    expect(originByDevices([], SELF, false, names)).toBeUndefined()
  })
  it('gravada pelos dois: só é de outro PC com certeza se for mais antiga que este', () => {
    expect(originByDevices([SELF, NOTE], SELF, false, names)).toBeUndefined()
    expect(originByDevices([SELF, NOTE], SELF, true, names)).toBe('Note')
    expect(originByDevices([SELF, NOTE, WORK], SELF, true, names)).toBe('')
  })
})

describe.runIf(process.env.AGENT_CODE_PG_INTEGRATION === '1')('ConversationOriginReader', () => {
  it('lê o carimbo da primeira mensagem e cai para a instalação sem ele', async () => {
    const pool = new Pool({
      host: process.env.AGENT_CODE_PG_HOST ?? '127.0.0.1',
      port: Number(process.env.AGENT_CODE_PG_PORT ?? 55432),
      user: 'postgres',
      password: process.env.AGENT_CODE_PG_PASSWORD ?? 'agent-code-test-password',
      database: 'postgres',
      max: 1
    })
    try {
      await pool.query('CREATE TEMP TABLE _x(i int); SET search_path TO pg_temp')
      await pool.query(POSTGRES_MIGRATIONS[0].sql)
      for (const id of [SELF, NOTE]) await pool.query("INSERT INTO installations(installation_id, app_version) VALUES($1, 't')", [id])
      const conv = async (id: string, devices: string[], text?: string): Promise<void> => {
        await pool.query("INSERT INTO conversations(conversation_id, payload, revision, content_hash, updated_by) VALUES($1, '{}', 1, 'h', $2)", [id, devices[0]])
        for (const d of devices) await pool.query('INSERT INTO conversation_device_state(conversation_id, installation_id) VALUES($1, $2)', [id, d])
        if (!text) return
        await pool.query("INSERT INTO sdk_sessions(conversation_id, session_id, mtime_ms, sdk_version) VALUES($1, 's', 1, 't')", [id])
        const entry = (at: number, content: string): string =>
          JSON.stringify({ type: 'user', timestamp: `2026-01-01T00:00:0${at}Z`, message: { role: 'user', content } })
        for (const [seq, value] of [entry(1, text), entry(2, stamp('Depois'))].entries()) {
          await pool.query("INSERT INTO sdk_session_entries(conversation_id, session_id, sequence, entry, content_hash) VALUES($1, 's', $2, $3, 'h')", [id, seq + 1, value])
        }
      }
      const stamp = (pc: string): string => `[Contexto do sistema: mensagem enviada do PC ${pc} em 30/12/2026, 01:17:51 (America/Sao_Paulo).]\n\noi`
      await conv('daqui', [SELF], stamp('Meu-PC'))
      await conv('de-la', [NOTE, SELF], stamp('Note'))
      await conv('celular', [NOTE], stamp('X').replace('do PC X', 'do celular, pela ponte LAN do PC Note'))
      await conv('exclusiva', [NOTE], stamp('Note'))
      await conv('sem-carimbo', [NOTE])
      await conv('ambigua', [SELF, NOTE])
      const origins = await new ConversationOriginReader(pool, SELF, 'meu-pc').read(
        ['daqui', 'de-la', 'celular', 'sem-carimbo', 'ambigua', 'nao-existe']
      )
      expect(origins).toEqual({ daqui: null, 'de-la': 'Note', celular: 'Note', 'sem-carimbo': 'Note' })
    } finally {
      await pool.end()
    }
  })
})
