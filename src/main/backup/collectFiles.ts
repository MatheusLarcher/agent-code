import { lstat, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { VALID_SKILL_DIRECTORY } from '../skillDirs'
import type { BackupGroup, BackupItemType } from './inventory'
import { isSafeZipSegment } from './manifest'

/**
 * A coleta dos arquivos de cada item: só LISTA o que vai entrar (caminho no
 * disco → caminho no zip); quem lê e grava é o escritor do zip.
 *
 * Link simbólico nunca é seguido — nem pasta, nem arquivo: um link levaria para
 * dentro do backup algo de fora das pastas do app. Vira aviso no manifesto.
 * O que não existe no disco simplesmente não entra.
 */

export interface SourceFile {
  type: BackupItemType
  group: BackupGroup
  /** Caminho absoluto no disco. */
  abs: string
  /** Caminho dentro do zip. */
  zip: string
}

type Kind = 'arquivo' | 'pasta' | 'link' | 'ausente' | 'outro'

async function kindOf(path: string): Promise<Kind> {
  try {
    const info = await lstat(path)
    if (info.isSymbolicLink()) return 'link'
    if (info.isDirectory()) return 'pasta'
    return info.isFile() ? 'arquivo' : 'outro'
  } catch {
    return 'ausente'
  }
}

const linkSkipped = (zip: string): string => `Link simbólico pulado: ${zip}`

/** Ordem por código, não por idioma: a mesma lista em qualquer computador. */
const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** Todos os arquivos comuns de uma árvore, em ordem estável. */
export async function walkTree(dir: string, zipPrefix: string, avisos: string[]): Promise<Array<{ abs: string; zip: string }>> {
  const root = await kindOf(dir)
  if (root === 'link') avisos.push(linkSkipped(zipPrefix))
  if (root !== 'pasta') return []
  const found: Array<{ abs: string; zip: string }> = []
  const pending: Array<{ abs: string; zip: string }> = [{ abs: dir, zip: zipPrefix }]
  while (pending.length) {
    const current = pending.pop()!
    let entries
    try {
      entries = await readdir(current.abs, { withFileTypes: true })
    } catch {
      avisos.push(`Pasta que não pôde ser lida e ficou de fora: ${current.zip}`)
      continue
    }
    entries.sort((a, b) => byName(a.name, b.name))
    const folders: Array<{ abs: string; zip: string }> = []
    for (const entry of entries) {
      const zip = `${current.zip}/${entry.name}`
      if (entry.isSymbolicLink()) avisos.push(linkSkipped(zip))
      // Nome que não cabe num zip portátil (barra invertida, só existe fora do Windows).
      else if (!isSafeZipSegment(entry.name)) avisos.push(`Nome não suportado, ficou de fora: ${JSON.stringify(zip)}`)
      else if (entry.isDirectory()) folders.push({ abs: join(current.abs, entry.name), zip })
      else if (entry.isFile()) found.push({ abs: join(current.abs, entry.name), zip })
    }
    // Pilha: empilha ao contrário para visitar as pastas na ordem dos nomes.
    for (let index = folders.length - 1; index >= 0; index -= 1) pending.push(folders[index])
  }
  return found.sort((a, b) => byName(a.zip, b.zip))
}

/** Um arquivo só; `[]` se não existe. */
export async function singleFile(abs: string, zip: string, avisos: string[]): Promise<Array<{ abs: string; zip: string }>> {
  const kind = await kindOf(abs)
  if (kind === 'link') avisos.push(linkSkipped(zip))
  return kind === 'arquivo' ? [{ abs, zip }] : []
}

/** As pastas de primeiro nível de `dir` (sem links), em ordem estável. */
async function folders(dir: string, zipPrefix: string, avisos: string[]): Promise<string[]> {
  const root = await kindOf(dir)
  if (root === 'link') avisos.push(linkSkipped(zipPrefix))
  if (root !== 'pasta') return []
  const names: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (entry.isSymbolicLink()) avisos.push(linkSkipped(`${zipPrefix}/${entry.name}`))
    else if (entry.isDirectory()) names.push(entry.name)
  }
  return names.sort(byName)
}

/** O login guardado de cada conta Claude: só os dois arquivos, nunca o resto da pasta da conta. */
const ACCOUNT_FILES = ['.credentials.json', '.claude.json'] as const

/**
 * `login-claude/padrao/.credentials.json` (a conta padrão, de `~/.claude`) e
 * `login-claude/contas/<id>/…` (as contas extras, de `claude-accounts/<id>/`).
 */
export async function collectLogin(claudeHome: string, accountsDir: string, avisos: string[]): Promise<Array<{ abs: string; zip: string }>> {
  const found = await singleFile(join(claudeHome, '.credentials.json'), 'login-claude/padrao/.credentials.json', avisos)
  for (const id of await folders(accountsDir, 'login-claude/contas', avisos)) {
    if (!isSafeZipSegment(id)) continue
    for (const name of ACCOUNT_FILES) {
      found.push(...(await singleFile(join(accountsDir, id, name), `login-claude/contas/${id}/${name}`, avisos)))
    }
  }
  return found
}

/** Os manifestos (skillManager.ts) das skills que o app instala sozinho: voltam com o app, não com o backup. */
const MANAGED_SKILL_MANIFESTS = ['.agent-code-bundled.json', '.agent-code-seeded.json'] as const

export async function managedSkills(skillsDir: string): Promise<Set<string>> {
  const managed = new Set<string>()
  for (const manifest of MANAGED_SKILL_MANIFESTS) {
    try {
      const parsed = JSON.parse(await readFile(join(skillsDir, manifest), 'utf8')) as { skills?: unknown }
      if (Array.isArray(parsed.skills)) for (const name of parsed.skills) if (typeof name === 'string') managed.add(name)
    } catch {
      // Manifesto ausente ou ilegível: nenhuma skill é dada como do app (igual ao skillManager).
    }
  }
  return managed
}

/** Skill do usuário = pasta de `skills/` que não está em nenhum dos dois manifestos. */
export async function collectUserSkills(skillsDir: string, avisos: string[]): Promise<Array<{ abs: string; zip: string }>> {
  const names = await folders(skillsDir, 'extras/skills', avisos)
  if (!names.length) return []
  const managed = await managedSkills(skillsDir)
  const found: Array<{ abs: string; zip: string }> = []
  for (const name of names) {
    // `.agent-code-new` é a pasta de uma instalação pela metade (skillDirs.ts), não uma skill.
    if (managed.has(name) || !VALID_SKILL_DIRECTORY.test(name) || !isSafeZipSegment(name) || name.endsWith('.agent-code-new')) continue
    found.push(...(await walkTree(join(skillsDir, name), `extras/skills/${name}`, avisos)))
  }
  return found
}
