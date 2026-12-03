import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { PostgresConnectionDraft } from '../../shared/ipc'
import type { ArchiveDump, ArchiveDumper, ArchiveDumpRequest } from './dumpArchive'
import type { BackupGeneratorDeps, BackupSources, SecretCodec } from './generator'

/**
 * Apoio só dos testes do gerador (generator.test.ts e fixtures.test.ts): uma
 * instalação inteira de mentira numa pasta temporária e um dump falso, sem
 * PostgreSQL. Nada aqui é dado real nem segredo real.
 */

/** Nunca é usado: o dump falso não conecta em nada. */
const FAKE_DRAFT: PostgresConnectionDraft = {
  host: '127.0.0.1',
  port: 1,
  user: 'ninguem',
  password: '',
  maintenanceDatabase: 'postgres',
  tlsMode: 'disable',
  ca: ''
}

export const FAKE_EMAIL = 'pessoa@exemplo.invalid'

export const b64 = (clear: string): string => Buffer.from(clear, 'utf8').toString('base64')

/** Faz de conta que é o safeStorage: abre base64. */
export const fakeSecrets: SecretCodec = { decrypt: (cipher) => Buffer.from(cipher, 'base64').toString('utf8') }

/** As chaves de configuração guardadas: as de backup, as do pareamento e as 'fora'. */
export const FAKE_KEYS: Record<string, string> = {
  'config.voice.voice': '"voz-de-exemplo"',
  'config.ollama.apiKey': JSON.stringify({ safeStorage: b64('"chave-ficticia-ollama"') }),
  codexAuth: JSON.stringify({ enc: b64('{"tokens":"ficticio-codex"}') }),
  'config.skillCatalog.tiered': 'true',
  'agentcode.po-authorizations.v1': '{"projeto-a":true}',
  // Nunca entram:
  'config.remoteToken': '"token-do-celular-ficticio"',
  'config.remoteEnabled': 'true',
  'config.chromeBridgeToken': '"token-da-extensao-ficticio"',
  'agentcode.claude-account-credentials.v1': '{"enc":"cifra-desta-maquina"}',
  'agentcode.micId': '"microfone-ficticio"'
}

/** Os valores que NÃO podem aparecer em nenhum arquivo do backup. */
export const FORBIDDEN_VALUES = [
  'token-do-celular-ficticio',
  'token-da-extensao-ficticio',
  'cifra-desta-maquina',
  'microfone-ficticio',
  'frase-selada-ficticia',
  FAKE_EMAIL
]

export async function put(root: string, rel: string, text = 'conteúdo de exemplo'): Promise<string> {
  const file = join(root, rel)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, text)
  return file
}

/** As raízes de uma instalação de mentira, já com um pouco de tudo dentro. */
export async function fakeInstallation(root: string): Promise<BackupSources> {
  const sources: BackupSources = {
    roots: {
      dados: join(root, 'dados'),
      local: join(root, 'local'),
      userData: join(root, 'userData'),
      maquina: join(root, 'maquina'),
      ponteiro: join(root, 'ponteiro')
    },
    claudeHome: join(root, 'claude-home'),
    claudeJson: join(root, 'claude.json')
  }
  const files: Array<[string, string?]> = [
    ['dados/planning/p1/plano.md', '# Plano de exemplo\n'],
    ['userData/attachments/c1/nota.txt', 'anexo de exemplo'],
    ['userData/po-chat/projeto-a.jsonl', '{"texto":"oi"}\n'],
    ['userData/scrum-chat.jsonl', '{"texto":"daily"}\n'],
    ['userData/project-icons/a.svg', '<svg/>'],
    ['dados/memories/MEMORY.md', '# Índice\n'],
    ['dados/memories/user/perfil.md', '# Perfil\n\nGosta de respostas curtas.\n'],
    ['dados/vault/secret-vault.json', '{"cofre":"cifrado-ficticio"}'],
    ['dados/vault/frase.local', 'frase-selada-ficticia'],
    ['claude-home/.credentials.json', '{"token":"login-ficticio"}'],
    ['local/claude-accounts/conta-1/.credentials.json', '{"token":"login-ficticio-1"}'],
    ['local/claude-accounts/conta-1/projects/historico.jsonl', 'fica de fora'],
    ['dados/skills/minha-skill/SKILL.md', '---\nname: minha-skill\n---\n'],
    ['dados/skills/do-app/SKILL.md'],
    ['dados/skills/semeada/SKILL.md'],
    ['dados/skills/.agent-code-bundled.json', JSON.stringify({ skills: ['do-app'] })],
    ['dados/skills/.agent-code-seeded.json', JSON.stringify({ skills: ['semeada'] })],
    // Fora do backup por classificação:
    ['userData/remote-pairing.json', '{"token":"token-do-celular-ficticio"}'],
    ['local/logs/app.log', 'log'],
    [
      'claude.json',
      JSON.stringify({
        oauthAccount: { emailAddress: FAKE_EMAIL },
        mcpServers: { remoto: { type: 'http', url: 'https://exemplo.invalid/mcp' } }
      })
    ],
    ['claude-home/plugins/installed_plugins.json', JSON.stringify({ version: 2, plugins: { 'formatador@loja-exemplo': [] } })]
  ]
  for (const [rel, text] of files) await put(root, rel, text)
  return sources
}

/**
 * O dump falso: grava bytes que mudam a cada chamada (como o cabeçalho com a
 * data do pg_dump) e devolve um `contentHash` que só depende do arquivo pedido.
 */
export function fakeDumper(hooks: { before?: (request: ArchiveDumpRequest) => void | Promise<void> } = {}): ArchiveDumper & {
  calls: ArchiveDumpRequest[]
} {
  const calls: ArchiveDumpRequest[] = []
  const dumper = async (request: ArchiveDumpRequest): Promise<ArchiveDump> => {
    calls.push(request)
    await writeFile(request.file, `PGDMP falso ${request.archive} ${randomUUID()}\n`)
    await hooks.before?.(request)
    return {
      serverVersion: '18.0',
      schemaVersion: 42,
      tables:
        request.archive === 'conversas'
          ? { conversations: 2, board_items: 1, installations: 1, schema_migrations: 42 }
          : { memory_entries: 1, memory_proposals: 0, installations: 1, schema_migrations: 42 },
      contentHash: createHash('sha256').update(`conteudo-falso-${request.archive}`).digest('hex'),
      avisos: []
    }
  }
  return Object.assign(dumper, { calls })
}

/** Cada geração num instante diferente: o `createdAt` não pode mexer no hash. */
let clock = Date.parse('2026-01-02T03:04:05.000Z')

export function fakeDeps(
  sources: BackupSources,
  tempDir: string,
  overrides: Partial<BackupGeneratorDeps> = {}
): BackupGeneratorDeps & { logs: string[] } {
  const logs: string[] = []
  return {
    sources: () => sources,
    database: async () => ({ draft: FAKE_DRAFT }),
    binDir: () => '/nao/usado',
    readKey: async (key) => FAKE_KEYS[key] ?? null,
    secrets: fakeSecrets,
    appVersion: '0.0.0-exemplo',
    machine: 'pc-de-exemplo',
    installationId: () => 'instalacao-de-exemplo',
    tempDir: () => tempDir,
    log: (line) => logs.push(line),
    now: () => (clock += 60_000),
    dump: fakeDumper(),
    ...overrides,
    logs
  }
}
