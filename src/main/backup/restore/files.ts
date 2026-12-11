import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { VALID_SKILL_DIRECTORY } from '../../skillDirs'
import type { BackupSources } from '../collect'
import { managedSkills } from '../collectFiles'
import { pathsOfGroup, type BackupGroup, type BackupItemType } from '../inventory'
import { exists, swap, type RestoreJournal } from './journal'

/**
 * A volta dos ARQUIVOS de cada grupo, a partir da pasta onde o backup foi
 * extraído (`novo/`). Cada grupo substitui o que tem (decisão do usuário:
 * restaurar troca tudo), com três cuidados:
 *
 * - o cofre só é trocado se o backup traz um — sem ele, o espelho do banco
 *   recriaria o arquivo e as duas cópias ficariam diferentes;
 * - o login das contas Claude só volta no MESMO computador do backup, e só onde a
 *   conta não está logada: um login velho por cima de um válido derrubaria a
 *   conta (o token gira a cada uso), e o mesmo login em dois PCs derruba um deles;
 * - nas skills e no MCP, só o que é do usuário: as skills que o app instala e o
 *   resto do `.claude.json` ficam como estão.
 */

/** Como cada item de árvore aparece no zip (o mesmo prefixo do gerador, collect.ts). */
const TREE_PREFIX: Partial<Record<BackupItemType, string>> = {
  anexos: 'anexos',
  planos: 'planos',
  'po-chat': 'po-chat',
  'icones-projeto': 'icones-projeto',
  memorias: 'memorias'
}

type Json = Record<string, unknown>
const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as unknown
  } catch {
    return undefined
  }
}

async function listDirs(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  return entries.filter((entry) => entry.isDirectory() && !entry.isSymbolicLink()).map((entry) => entry.name)
}

export interface FileRestoreContext {
  workDir: string
  journal: RestoreJournal
  sources: BackupSources
  /** A pasta extraída do arquivo que traz o grupo. */
  novo: string
  /** O backup foi feito nesta instalação? O login do Claude só volta nesse caso. */
  sameInstallation: boolean
  log(line: string): void
}

async function restoreTrees(ctx: FileRestoreContext, group: BackupGroup): Promise<void> {
  for (const entry of pathsOfGroup(group)) {
    if (entry.cls.kind !== 'dado') continue
    const item = entry.cls.item
    const target = join(ctx.sources.roots[entry.root], entry.name)
    const prefix = TREE_PREFIX[item]
    if (prefix) {
      const source = join(ctx.novo, prefix)
      await swap(ctx.workDir, ctx.journal, target, (await exists(source)) ? source : null)
    } else if (item === 'scrum-chat') {
      const source = join(ctx.novo, 'scrum-chat.jsonl')
      await swap(ctx.workDir, ctx.journal, target, (await exists(source)) ? source : null)
    } else if (item === 'cofre') {
      const source = join(ctx.novo, 'cofre', 'secret-vault.json')
      if (await exists(source)) await swap(ctx.workDir, ctx.journal, join(target, 'secret-vault.json'), source)
    } else if (item === 'login-claude') {
      // Login de outro PC aqui = os dois com o mesmo refresh token: quando um renova, o do outro morre ("session expired").
      if (ctx.sameInstallation) await restoreLogin(ctx, target)
      else ctx.log('restauração: backup de outro computador; o login do Claude não foi copiado (entre na conta neste PC)')
    } else if (item === 'skills') {
      await restoreSkills(ctx, target)
    }
  }
}

/** Grava cada arquivo de login só onde ele falta. */
async function restoreLogin(ctx: FileRestoreContext, accountsDir: string): Promise<void> {
  const base = join(ctx.novo, 'login-claude')
  const pairs: Array<{ source: string; target: string }> = [
    { source: join(base, 'padrao', '.credentials.json'), target: join(ctx.sources.claudeHome, '.credentials.json') }
  ]
  for (const id of await listDirs(join(base, 'contas'))) {
    for (const name of ['.credentials.json', '.claude.json']) {
      pairs.push({ source: join(base, 'contas', id, name), target: join(accountsDir, id, name) })
    }
  }
  for (const { source, target } of pairs) {
    if (!(await exists(source))) continue
    if (await exists(target)) {
      ctx.log(`restauração: login já presente, mantido: ${target}`)
      continue
    }
    await swap(ctx.workDir, ctx.journal, target, source)
  }
}

/** Troca as skills do usuário pelas do backup; as que o app instala ficam. */
async function restoreSkills(ctx: FileRestoreContext, skillsDir: string): Promise<void> {
  const managed = await managedSkills(skillsDir)
  const fromBackup = join(ctx.novo, 'extras', 'skills')
  const backupNames = new Set(await listDirs(fromBackup))
  const current = (await listDirs(skillsDir)).filter((name) => VALID_SKILL_DIRECTORY.test(name) && !name.endsWith('.agent-code-new'))
  for (const name of [...new Set([...current, ...backupNames])].sort()) {
    if (managed.has(name)) {
      if (backupNames.has(name)) ctx.log(`restauração: a skill "${name}" já vem com o app; a do backup não foi usada`)
      continue
    }
    await swap(ctx.workDir, ctx.journal, join(skillsDir, name), backupNames.has(name) ? join(fromBackup, name) : null)
  }
}

/**
 * Os servidores MCP do `.claude.json`: os do usuário e os de cada projeto
 * passam a ser os do backup; o resto do arquivo (preferências, histórico) fica.
 */
async function restoreMcp(ctx: FileRestoreContext): Promise<void> {
  const backup = await readJson(join(ctx.novo, 'extras', 'mcp.json'))
  const saved = isRecord(backup) ? backup : {}
  const file = ctx.sources.claudeJson
  const currentRaw = await readJson(file)
  if (currentRaw === undefined && (await exists(file))) {
    ctx.log('restauração: .claude.json ilegível; os servidores MCP não foram trocados')
    return
  }
  const current: Json = isRecord(currentRaw) ? { ...currentRaw } : {}
  const hadAny = isRecord(current.mcpServers) || (isRecord(current.projects) && Object.values(current.projects).some((p) => isRecord(p) && 'mcpServers' in p))
  if (!hadAny && !isRecord(saved.user) && !isRecord(saved.projects)) return

  if (isRecord(saved.user)) current.mcpServers = saved.user
  else delete current.mcpServers
  const projects: Json = isRecord(current.projects) ? { ...current.projects } : {}
  for (const [path, value] of Object.entries(projects)) {
    if (isRecord(value) && 'mcpServers' in value) {
      const { mcpServers: _drop, ...rest } = value
      projects[path] = rest
    }
  }
  if (isRecord(saved.projects)) {
    for (const [path, servers] of Object.entries(saved.projects)) {
      if (!isRecord(servers)) continue
      projects[path] = { ...(isRecord(projects[path]) ? (projects[path] as Json) : {}), mcpServers: servers }
    }
  }
  if (Object.keys(projects).length || isRecord(current.projects)) current.projects = projects
  const staged = join(ctx.journal.root, 'claude.json.novo')
  await writeFile(staged, `${JSON.stringify(current, null, 2)}\n`, 'utf8')
  await swap(ctx.workDir, ctx.journal, file, staged)
}

export async function restoreGroupFiles(ctx: FileRestoreContext, group: BackupGroup): Promise<void> {
  await restoreTrees(ctx, group)
  if (group === 'extras') await restoreMcp(ctx)
}
