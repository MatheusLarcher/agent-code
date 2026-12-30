import type { Pool } from 'pg'

/**
 * De qual PC veio cada conversa (a nuvem amarela da barra lateral), só LENDO o que o banco já
 * tem — sem coluna nova, para não depender da versão do app no outro PC:
 *
 * 1. o carimbo da primeira mensagem ("mensagem enviada do PC X em…", agentSession.ts), gravado
 *    na sessão do agente e copiado pela sincronização;
 * 2. sem carimbo (conversa antiga ou sem sessão), as instalações que já gravaram a conversa.
 *
 * shortcut: compara pelo nome do computador; renomear este PC faz as conversas antigas dele
 * aparecerem com o nome velho. Guardar o id da instalação na conversa se isso incomodar.
 */

/** Nome do outro PC; '' = veio de outro PC, nome desconhecido; null = nasceu neste.
 *  Id ausente = ainda não dá para saber (perguntar de novo depois). */
export type ConversationOrigins = Record<string, string | null>

const BATCH = 200
/** O carimbo está na primeira mensagem do usuário, logo no começo da sessão. */
const FIRST_ENTRIES = 12
/** Conversas olhadas por instalação para descobrir o nome dela. */
const NAME_SAMPLE = 5

const STAMP_SQL = `
  SELECT DISTINCT ON (ss.conversation_id) ss.conversation_id AS id, e.pc
  FROM sdk_sessions ss
  CROSS JOIN LATERAL (
    SELECT u.ts, substring(u.txt from 'mensagem enviada do (?:PC|celular, pela ponte LAN do PC) (\\S+) em [0-9]') AS pc
    FROM (
      SELECT x.entry->>'timestamp' AS ts, x.entry->>'type' AS kind, x.entry::text AS txt
      FROM sdk_session_entries x
      WHERE x.conversation_id = ss.conversation_id AND x.session_id = ss.session_id AND x.subpath = ''
      ORDER BY x.sequence LIMIT ${FIRST_ENTRIES}
    ) u WHERE u.kind = 'user'
  ) e
  WHERE ss.conversation_id = ANY($1::text[]) AND e.pc IS NOT NULL
  ORDER BY ss.conversation_id, e.ts`

const DEVICES_SQL = `
  SELECT c.conversation_id AS id, array_agg(s.installation_id::text) AS devices,
         c.created_at < (SELECT created_at FROM installations WHERE installation_id = $2) AS older
  FROM conversations c JOIN conversation_device_state s ON s.conversation_id = c.conversation_id
  WHERE c.conversation_id = ANY($1::text[])
  GROUP BY c.conversation_id`

/** Conversas que só UMA instalação gravou: o carimbo delas dá o nome dessa instalação. */
const EXCLUSIVE_SQL = `
  SELECT id, device FROM (
    SELECT s.conversation_id AS id, min(s.installation_id::text) AS device,
           row_number() OVER (PARTITION BY min(s.installation_id::text) ORDER BY max(s.updated_at) DESC) AS rn
    FROM conversation_device_state s
    WHERE EXISTS (SELECT 1 FROM sdk_sessions x WHERE x.conversation_id = s.conversation_id)
    GROUP BY s.conversation_id HAVING count(*) = 1
  ) q WHERE rn <= ${NAME_SAMPLE}`

/** Sem carimbo: decide pelas instalações que gravaram a conversa. `undefined` = ambíguo. */
export function originByDevices(
  devices: readonly string[],
  self: string,
  /** A conversa é mais antiga que a instalação deste PC: não pode ter nascido aqui. */
  older: boolean,
  names: ReadonlyMap<string, string>
): string | null | undefined {
  const others = devices.filter((id) => id !== self)
  if (!others.length) return devices.length ? null : undefined
  if (devices.length > others.length && !older) return undefined
  return others.length === 1 ? (names.get(others[0]) ?? '') : ''
}

export class ConversationOriginReader {
  /** O carimbo da primeira mensagem não muda: lido uma vez por conversa. */
  private readonly stamps = new Map<string, string>()
  private names: ReadonlyMap<string, string> | null = null

  constructor(
    private readonly pool: Pool,
    private readonly self: string,
    private readonly machine: string
  ) {}

  async read(ids: readonly string[]): Promise<ConversationOrigins> {
    await this.loadStamps(ids)
    const origins: ConversationOrigins = {}
    const unknown: string[] = []
    for (const id of ids) {
      const pc = this.stamps.get(id)
      if (pc) origins[id] = this.other(pc)
      else unknown.push(id)
    }
    if (!unknown.length) return origins
    const { rows } = await this.pool.query<{ id: string; devices: string[]; older: boolean | null }>(DEVICES_SQL, [unknown, this.self])
    if (rows.some((row) => row.devices.some((id) => id !== this.self))) this.names ??= await this.loadNames()
    for (const row of rows) {
      const pc = originByDevices(row.devices, this.self, row.older === true, this.names ?? new Map())
      if (pc !== undefined) origins[row.id] = pc && this.other(pc)
    }
    return origins
  }

  /** O próprio PC reinstalado tem outro id de instalação e o mesmo nome: não é "outro PC". */
  private other(pc: string): string | null {
    return pc.toLowerCase() === this.machine.toLowerCase() ? null : pc
  }

  private async loadStamps(ids: readonly string[]): Promise<void> {
    const missing = ids.filter((id) => !this.stamps.has(id))
    for (let i = 0; i < missing.length; i += BATCH) {
      const { rows } = await this.pool.query<{ id: string; pc: string }>(STAMP_SQL, [missing.slice(i, i + BATCH)])
      for (const row of rows) this.stamps.set(row.id, row.pc)
    }
  }

  private async loadNames(): Promise<Map<string, string>> {
    const { rows } = await this.pool.query<{ id: string; device: string }>(EXCLUSIVE_SQL)
    await this.loadStamps(rows.map((row) => row.id))
    const votes = new Map<string, Map<string, number>>()
    for (const { id, device } of rows) {
      const pc = this.stamps.get(id)
      if (!pc) continue
      const count = votes.get(device) ?? new Map<string, number>()
      count.set(pc, (count.get(pc) ?? 0) + 1)
      votes.set(device, count)
    }
    return new Map([...votes].map(([device, count]) => [device, [...count].sort((a, b) => b[1] - a[1])[0][0]]))
  }
}
