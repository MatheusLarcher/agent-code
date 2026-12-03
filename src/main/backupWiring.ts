import { homedir, hostname } from 'node:os'
import { join } from 'node:path'
import { Client } from 'pg'
import { BACKUP_DEFAULT_FOLDER } from '../shared/backup'
import type { PostgresConnectionDraft } from '../shared/ipc'
import { machineConfigDir } from './accounts/accountDirs'
import { variantProfile } from './appVariant'
import { generateBackup, type BackupSources, type SecretCodec } from './backup/generator'
import { computeFingerprint } from './backup/service/fingerprint'
import { BackupService } from './backup/service/backupService'
import { devDataDir, devUserHome } from './devDataDir'
import { machineLocalDir } from './machineLocalDir'
import { backupKey, backupPasswordStatus } from './memory/memoryRuntime'
import { POSTGRES_DATABASE } from './persistence/bootstrapStore'
import { readPersistedKv } from './persistence/kvFacade'
import { postgresClientConfig } from './persistence/postgresProvisioning'

/**
 * Liga a rotina de backup em arquivo ao resto do main: as pastas de cada raiz,
 * o banco em uso, o selo do sistema e a senha. Separado do index.ts, que só
 * cria o serviço, registra o IPC e chama `init`/`start`/`dispose`.
 *
 * Na instância isolada (`AGENT_CODE_DEV_DATA_DIR`) a home do Claude é a dela —
 * o backup nunca lê nem escreve o `~/.claude` real numa cópia de teste.
 */

export interface BackupWiringDeps {
  appVersion: string
  documentsDir(): string
  userDataDir(): string
  dataDir(): string
  localDir(): string
  binDir(): string
  installationId(): string
  /** O banco em uso (local ou nuvem); null sem PostgreSQL pronto. */
  database(): Promise<{ draft: PostgresConnectionDraft } | null>
  secrets: SecretCodec
  changed(): void
  log(line: string): void
}

/** `~/.claude` e `~/.claude.json` (os da instância isolada, numa cópia de teste). */
export function claudePaths(): { claudeHome: string; claudeJson: string } {
  const dev = devUserHome()
  if (dev) return { claudeHome: join(dev, '.claude'), claudeJson: join(dev, '.claude.json') }
  const configDir = process.env['CLAUDE_CONFIG_DIR']?.trim()
  return { claudeHome: machineConfigDir(), claudeJson: configDir ? join(configDir, '.claude.json') : join(homedir(), '.claude.json') }
}

export function backupSources(deps: Pick<BackupWiringDeps, 'dataDir' | 'localDir' | 'userDataDir'>): BackupSources {
  return {
    roots: {
      dados: deps.dataDir(),
      local: deps.localDir(),
      userData: deps.userDataDir(),
      maquina: machineLocalDir(),
      ponteiro: join(devDataDir() ?? homedir(), variantProfile().homeDirName)
    },
    ...claudePaths()
  }
}

/** Sem conversa e sem memória: a primeira abertura (mostra as boas-vindas). */
async function isEmptyInstall(deps: BackupWiringDeps): Promise<boolean> {
  const database = await deps.database()
  if (!database) return false
  const client = new Client(postgresClientConfig(database.draft, POSTGRES_DATABASE))
  client.on('error', () => undefined)
  try {
    await client.connect()
    const result = await client.query<{ n: string }>(
      'SELECT ((SELECT count(*) FROM conversations) + (SELECT count(*) FROM memory_entries))::text AS n'
    )
    return Number(result.rows[0]?.n ?? 1) === 0
  } catch {
    return false
  } finally {
    await client.end().catch(() => undefined)
  }
}

export function createBackupService(deps: BackupWiringDeps): BackupService {
  const tempDir = (): string => join(machineLocalDir(), 'backups-tmp')
  const generatorDeps = {
    sources: () => backupSources(deps),
    database: () => deps.database(),
    binDir: () => deps.binDir(),
    readKey: (key: string) => readPersistedKv(key),
    secrets: deps.secrets,
    appVersion: deps.appVersion,
    machine: hostname(),
    installationId: () => deps.installationId(),
    tempDir,
    log: (line: string) => deps.log(line)
  }
  return new BackupService({
    generate: (opts) => generateBackup(generatorDeps, opts),
    backupKey,
    passwordStatus: backupPasswordStatus,
    defaultDir: () => join(deps.documentsDir(), BACKUP_DEFAULT_FOLDER),
    safetyDir: () => join(machineLocalDir(), 'backups-antes-da-restauracao'),
    stateFile: () => join(deps.userDataDir(), 'backup-estado.json'),
    machine: hostname(),
    fingerprint: () =>
      computeFingerprint({
        database: () => deps.database(),
        dataPaths: () => {
          const sources = backupSources(deps)
          return [sources.roots.dados, join(sources.roots.userData, 'attachments'), join(sources.roots.userData, 'po-chat')]
        },
        log: deps.log
      }),
    isEmptyInstall: () => isEmptyInstall(deps),
    changed: deps.changed,
    log: deps.log
  })
}
