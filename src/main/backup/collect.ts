import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { collectMcp, collectPlugins } from './collectExtras'
import { collectLogin, collectUserSkills, singleFile, walkTree, type SourceFile } from './collectFiles'
import {
  BACKUP_GROUPS,
  DATA_ROOTS,
  GROUP_ARCHIVE,
  pathsOfGroup,
  unclassifiedNames,
  type BackupArchive,
  type BackupGroup,
  type BackupItemType,
  type DataRoot
} from './inventory'
import type { BackupPendencia } from './manifest'

/**
 * O que cada arquivo de backup leva, a partir da tabela única (inventory.ts):
 * a tabela diz ONDE cada item mora; aqui fica só COMO ele entra no zip.
 */

export interface BackupSources {
  /** As pastas absolutas de cada raiz onde o app grava. */
  roots: Record<DataRoot, string>
  /** `~/.claude`: login da conta padrão, plugins e settings.json. */
  claudeHome: string
  /** `~/.claude.json`: os servidores MCP do usuário e de cada projeto. */
  claudeJson: string
}

export interface CollectedArchive {
  files: SourceFile[]
  /** Itens montados na memória (JSON pequeno), já com o caminho no zip. */
  buffers: Array<{ type: BackupItemType; group: BackupGroup; zip: string; data: Buffer }>
  pendencias: BackupPendencia[]
  avisos: string[]
}

type Collector = (abs: string, sources: BackupSources, avisos: string[]) => Promise<Array<{ abs: string; zip: string }>>

const tree =
  (zipPrefix: string): Collector =>
  (abs, _sources, avisos) =>
    walkTree(abs, zipPrefix, avisos)

/**
 * Como cada tipo de item de arquivo entra no zip. `banco` e `chaves` não são
 * arquivos do disco; `mcp` e `plugins` saem da configuração do Claude (abaixo).
 */
export const FILE_COLLECTORS: Partial<Record<BackupItemType, Collector>> = {
  anexos: tree('anexos'),
  planos: tree('planos'),
  'po-chat': tree('po-chat'),
  'icones-projeto': tree('icones-projeto'),
  'scrum-chat': (abs, _sources, avisos) => singleFile(abs, 'scrum-chat.jsonl', avisos),
  // Tudo de memories/: os .md, o índice, o diário da projeção e as subpastas.
  memorias: tree('memorias'),
  // Só o cofre: a chave selada deste computador (frase.local) e os .tmp nunca saem daqui.
  cofre: (abs, _sources, avisos) => singleFile(join(abs, 'secret-vault.json'), 'cofre/secret-vault.json', avisos),
  'login-claude': (abs, sources, avisos) => collectLogin(sources.claudeHome, abs, avisos),
  skills: (abs, _sources, avisos) => collectUserSkills(abs, avisos)
}

export const groupsOfArchive = (archive: BackupArchive): BackupGroup[] =>
  BACKUP_GROUPS.filter((group) => GROUP_ARCHIVE[group] === archive)

export async function collectArchive(archive: BackupArchive, sources: BackupSources): Promise<CollectedArchive> {
  const out: CollectedArchive = { files: [], buffers: [], pendencias: [], avisos: [] }
  for (const group of groupsOfArchive(archive)) {
    for (const entry of pathsOfGroup(group)) {
      if (entry.cls.kind !== 'dado') continue
      const type = entry.cls.item
      const collector = FILE_COLLECTORS[type]
      if (!collector) {
        out.avisos.push(`O item "${entry.name}" ainda não sabe entrar no backup e ficou de fora.`)
        continue
      }
      const found = await collector(join(sources.roots[entry.root], entry.name), sources, out.avisos)
      for (const file of found) out.files.push({ type, group, ...file })
    }
    if (group === 'extras') {
      const extras = [
        { type: 'mcp' as const, zip: 'extras/mcp.json', ...(await collectMcp(sources.claudeJson, out.avisos)) },
        { type: 'plugins' as const, zip: 'extras/plugins.json', ...(await collectPlugins(sources.claudeHome, out.avisos)) }
      ]
      for (const extra of extras) {
        if (extra.data) out.buffers.push({ type: extra.type, group, zip: extra.zip, data: extra.data })
        out.pendencias.push(...extra.pendencias)
      }
    }
  }
  return out
}

/**
 * O que apareceu no primeiro nível de uma raiz e ninguém classificou: não entra
 * no backup, mas não pode passar em silêncio — vai para o log e para o manifesto.
 */
export async function unclassifiedInRoots(roots: Record<DataRoot, string>): Promise<string[]> {
  const avisos: string[] = []
  for (const root of DATA_ROOTS) {
    const names = await readdir(roots[root]).catch(() => [] as string[])
    for (const name of unclassifiedNames(root, names).sort()) {
      avisos.push(`Item sem classificação na pasta "${root}", fora do backup: ${name}`)
    }
  }
  return avisos
}
