import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TOMBSTONES } from '../persistence/cloudSync/syncTables'
import { PERSISTED_KEY_REGISTRY } from '../persistence/keyRegistry'
import {
  BACKUP_GROUPS,
  GROUP_ARCHIVE,
  ITEM_GROUP,
  NON_POSTGRES_TABLES,
  PATH_INVENTORY,
  TABLE_INVENTORY,
  classifyPath,
  classifyTable,
  pathsOfGroup,
  tablesOfArchive,
  tablesOfGroup,
  unclassifiedNames,
  type DataRoot
} from './inventory'
import { KEY_INVENTORY, keysOfGroup, secretEncodingOf, sensitiveKeysWithoutEncoding } from './keyInventory'

const MAIN = join(__dirname, '..')

/** Todo .ts de src/main que não é teste, com o caminho relativo. */
function sources(dir = MAIN): Array<{ file: string; text: string }> {
  const found: Array<{ file: string; text: string }> = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'native') continue
      found.push(...sources(path))
    } else if (/\.ts$/.test(entry.name) && !/\.test\.ts$|\.d\.ts$/.test(entry.name)) {
      found.push({ file: relative(MAIN, path).replaceAll('\\', '/'), text: readFileSync(path, 'utf8') })
    }
  }
  return found
}

const ALL = sources().filter((source) => !source.file.startsWith('backup/inventory'))
const POSTGRES_FILES = ALL.filter(
  (source) => /^persistence\/postgres[A-Za-z]*\.ts$/.test(source.file) || source.file === 'persistence/cloudSync/syncTables.ts'
)

function createdTables(text: string): string[] {
  const names = [...text.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?([a-z_]+|\$\{TOMBSTONES\})/g)].map((match) => match[1])
  return names.map((name) => (name === '${TOMBSTONES}' ? TOMBSTONES : name))
}

/** Pares [tabela, tabela referenciada] das chaves estrangeiras declaradas no SQL. */
function foreignKeys(text: string): Array<[string, string]> {
  const pairs: Array<[string, string]> = []
  let current: string | null = null
  for (const line of text.split('\n')) {
    const table = /(?:CREATE TABLE (?:IF NOT EXISTS )?|ALTER TABLE (?:IF EXISTS )?(?:ONLY )?)([a-z_]+)/.exec(line)
    if (table) current = table[1]
    for (const ref of line.matchAll(/REFERENCES ([a-z_]+)\s*\(/g)) if (current) pairs.push([current, ref[1]])
  }
  return pairs
}

describe('inventário do backup: tabelas do banco', () => {
  it('toda tabela criada no código está classificada', () => {
    const missing = new Set<string>()
    for (const source of ALL) {
      for (const name of createdTables(source.text)) {
        if (!classifyTable(name) && !NON_POSTGRES_TABLES.includes(name)) missing.add(`${name} (${source.file})`)
      }
    }
    expect([...missing], 'tabela nova sem grupo: classifique em TABLE_INVENTORY (src/main/backup/inventory.ts)').toEqual([])
  })

  it('não sobra tabela classificada que o código já não cria', () => {
    const created = new Set(POSTGRES_FILES.flatMap((source) => createdTables(source.text)))
    expect(Object.keys(TABLE_INVENTORY).filter((name) => !created.has(name))).toEqual([])
    expect(created.size).toBeGreaterThanOrEqual(Object.keys(TABLE_INVENTORY).length)
  })

  it('dentro de um grupo, a tabela referenciada vem antes da que referencia', () => {
    const order = Object.keys(TABLE_INVENTORY)
    const wrong: string[] = []
    for (const [table, parent] of POSTGRES_FILES.flatMap((source) => foreignKeys(source.text))) {
      if (table === parent) continue
      const a = classifyTable(table)
      const b = classifyTable(parent)
      if (a?.kind !== 'dado' || b?.kind !== 'dado' || a.group !== b.group) continue
      if (order.indexOf(parent) > order.indexOf(table)) wrong.push(`${parent} deve vir antes de ${table}`)
    }
    expect(wrong).toEqual([])
    expect(POSTGRES_FILES.flatMap((source) => foreignKeys(source.text)).length).toBeGreaterThan(25)
  })

  it('um grupo só depende de tabelas dele mesmo ou de installations', () => {
    const cross: string[] = []
    for (const [table, parent] of POSTGRES_FILES.flatMap((source) => foreignKeys(source.text))) {
      const a = classifyTable(table)
      const b = classifyTable(parent)
      if (a?.kind !== 'dado' || parent === 'installations') continue
      if (b?.kind !== 'dado' || b.group !== a.group) cross.push(`${table} → ${parent}`)
    }
    expect(cross, 'restaurar um grupo sozinho quebraria esta chave estrangeira').toEqual([])
  })

  it('cada arquivo leva as tabelas dos seus grupos', () => {
    expect(tablesOfArchive('conversas')).toEqual(tablesOfGroup('conversas'))
    expect(tablesOfArchive('restante')).toEqual([...tablesOfGroup('memorias-cofre'), ...tablesOfGroup('extras')])
    expect(tablesOfGroup('conversas')).toContain('sdk_session_entries')
    expect(tablesOfGroup('memorias-cofre')).toEqual(['memory_entries', 'memory_proposals'])
  })
})

describe('inventário do backup: chaves de configuração', () => {
  it('toda chave registrada está classificada, e só elas', () => {
    expect(Object.keys(KEY_INVENTORY).sort()).toEqual(Object.keys(PERSISTED_KEY_REGISTRY).sort())
  })

  it('segredo cifrado pelo sistema que entra no backup tem a forma de abrir declarada', () => {
    expect(sensitiveKeysWithoutEncoding()).toEqual([])
  })

  it('o pareamento do celular e a senha do banco ficam de fora', () => {
    expect(KEY_INVENTORY['config.remoteToken'].kind).toBe('fora')
    expect(KEY_INVENTORY['config.remoteEnabled'].kind).toBe('fora')
    expect(keysOfGroup('memorias-cofre')).not.toContain('config.remoteToken')
  })

  it('as chaves de API e o login vão com Memórias e cofre, decifrados', () => {
    for (const key of ['config.typesafe.apiKey', 'config.kimi.apiKey', 'config.deepseek.apiKey', 'config.ollama.apiKey', 'config.voice.openaiKey'] as const) {
      expect(keysOfGroup('memorias-cofre')).toContain(key)
      expect(secretEncodingOf(key)).toBe('config')
    }
    expect(secretEncodingOf('codexAuth')).toBe('codex')
    expect(KEY_INVENTORY['agentcode.claude-account-credentials.v1'].kind).toBe('fora')
    expect(keysOfGroup('extras')).toContain('config.skillCatalog.categorias')
    expect(keysOfGroup('conversas')).toEqual(['agentcode.po-authorizations.v1'])
  })
})

/** `join(<raiz>, '<primeiro segmento>'` no código: a raiz e o nome que ela ganha. */
const ROOT_CALLS: Array<{ root: DataRoot; pattern: RegExp }> = [
  { root: 'userData', pattern: /join\(\s*app\.getPath\('userData'\),\s*'([^'/\\]+)'/g },
  { root: 'maquina', pattern: /join\(\s*machineLocalDir\(\),\s*'([^'/\\]+)'/g },
  { root: 'local', pattern: /join\(\s*(?:getCacheInfo\(\)\.localDir|localDataDir\(\)),\s*'([^'/\\]+)'/g },
  { root: 'dados', pattern: /join\(\s*getCacheInfo\(\)\.dir,\s*'([^'/\\]+)'/g }
]

/** O que existia nas pastas reais de uma instalação em 03/12/2026 (Linux). */
const OBSERVED: Record<DataRoot, string[]> = {
  dados: ['backups', 'memories', 'native', 'planning', 'skills', 'vault'],
  local: [
    '.agent-code-migration.json', 'agent-code.db', 'agent-code.db.pre-v2.bak', 'decisoes', 'logs', 'memoria-uso.jsonl',
    'memorias-longo-praso', 'migration-manifests', 'modelos', 'monitor-memorias.jsonl', 'sandbox', 'skillado',
    'vetores-escolha', 'voice-models'
  ],
  userData: [
    '.updaterId', 'Cache', 'Code Cache', 'Crashpad', 'DIPS', 'DIPS-wal', 'DawnGraphiteCache', 'DawnWebGPUCache',
    'Dictionaries', 'GPUCache', 'Local State', 'Local Storage', 'Network', 'Persistent State', 'Partitions', 'Preferences',
    'Session Storage', 'Shared Dictionary', 'SharedStorage', 'SharedStorage-wal', 'SingletonCookie', 'SingletonLock',
    'SingletonSocket', 'Trust Tokens', 'Trust Tokens-journal', 'agent-code-local', 'attachments', 'bibliotecario',
    'blob_storage', 'browser-profiles', 'chrome-extension', 'gpu-modo.json', 'handoff-project-queue.json', 'linux-control',
    'logs', 'po', 'po-decisions.log', 'postgres-pool-diagnostics.log', 'remote-pairing.json', 'restart-guard.json',
    'storage-bootstrap.json', 'trabalhos-fundo.json'
  ],
  maquina: ['backups-tmp', 'config.db', 'config.db-shm', 'config.db-wal', 'fila', 'ms-playwright', 'pgdata', 'postgres.log'],
  ponteiro: ['location.json']
}

describe('inventário do backup: pastas e arquivos', () => {
  it('toda pasta que o código monta a partir de uma raiz está classificada', () => {
    const missing = new Set<string>()
    for (const source of ALL) {
      for (const { root, pattern } of ROOT_CALLS) {
        for (const match of source.text.matchAll(pattern)) {
          if (!classifyPath(root, match[1])) missing.add(`${root}: ${match[1]} (${source.file})`)
        }
      }
    }
    expect([...missing], 'pasta nova sem classificação: inclua em PATH_INVENTORY (src/main/backup/inventory.ts)').toEqual([])
    // A varredura enxerga o código de verdade: se o padrão parar de casar, o teste não vira enfeite.
    const found = ALL.flatMap((source) => ROOT_CALLS.flatMap(({ pattern }) => [...source.text.matchAll(pattern)]))
    expect(found.length).toBeGreaterThan(15)
  })

  it('tudo o que existe numa instalação real está classificado', () => {
    for (const root of Object.keys(OBSERVED) as DataRoot[]) {
      expect(unclassifiedNames(root, OBSERVED[root]), `raiz ${root}`).toEqual([])
    }
    expect(unclassifiedNames('userData', ['pasta-que-ninguem-conhece'])).toEqual(['pasta-que-ninguem-conhece'])
  })

  it('nenhum item aparece duas vezes na mesma raiz', () => {
    const seen = PATH_INVENTORY.map((entry) => `${entry.root}/${entry.name}`)
    expect(seen.filter((name, index) => seen.indexOf(name) !== index)).toEqual([])
  })

  it('o que entra e o que fica de fora segue a decisão do plano', () => {
    expect(pathsOfGroup('conversas').map((entry) => entry.name).sort()).toEqual(
      ['attachments', 'planning', 'po-chat', 'project-icons', 'scrum-chat.jsonl']
    )
    expect(pathsOfGroup('memorias-cofre').map((entry) => entry.name).sort()).toEqual(['claude-accounts', 'memories', 'vault'])
    expect(pathsOfGroup('extras').map((entry) => entry.name)).toEqual(['skills'])
    for (const [root, name] of [
      ['userData', 'remote-pairing.json'], ['userData', 'browser-profiles'], ['userData', 'storage-bootstrap.json'],
      ['local', 'sandbox'], ['local', 'modelos'], ['maquina', 'ms-playwright'], ['userData', 'trabalhos-fundo.json']
    ] as Array<[DataRoot, string]>) {
      expect(classifyPath(root, name)?.cls.kind, `${root}/${name}`).toBe('fora')
    }
  })

  it('cada tipo de item de arquivo pertence ao grupo em que a pasta foi classificada', () => {
    for (const entry of PATH_INVENTORY) {
      if (entry.cls.kind !== 'dado') continue
      expect(ITEM_GROUP[entry.cls.item], entry.name).toBe(entry.cls.group)
    }
    expect(BACKUP_GROUPS.map((group) => GROUP_ARCHIVE[group])).toEqual(['conversas', 'restante', 'restante'])
  })
})
