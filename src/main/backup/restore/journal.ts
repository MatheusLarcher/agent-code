import { cp, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/**
 * O diário de uma restauração em curso (`<workDir>/em-curso.json`): cada troca
 * de pasta ou arquivo é anotada ANTES de acontecer, para que uma falha — ou o
 * app fechado no meio — volte tudo ao estado de antes.
 *
 * A troca é sempre "mover o atual para `antes/` e o novo para o lugar": nada do
 * usuário é apagado até a restauração terminar bem.
 */

export interface JournalSwap {
  /** O caminho trocado (pasta ou arquivo). */
  target: string
  /** Para onde o atual foi movido; `null` = não existia. */
  antes: string | null
}

export interface RestoreJournal {
  id: string
  /** `concluida` = o banco já foi gravado: daqui em diante não se desfaz mais nada. */
  state: 'em-curso' | 'concluida'
  startedAt: string
  /** A pasta de trabalho desta restauração. */
  root: string
  swaps: JournalSwap[]
  /** O arquivo com o valor de antes de cada chave trocada; `null` = nenhuma chave mexida. */
  keys: string | null
  /** Bancos auxiliares criados (apagados no fim, com sucesso ou não). */
  aux: string[]
}

export const JOURNAL_FILE = 'em-curso.json'

export const journalPath = (workDir: string): string => join(workDir, JOURNAL_FILE)

export async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch {
    return false
  }
}

/** Move pasta ou arquivo; entre discos diferentes, copia e apaga a origem. */
export async function move(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true })
  try {
    await rename(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
    await cp(from, to, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true })
    await rm(from, { recursive: true, force: true })
  }
}

export async function writeJournal(workDir: string, journal: RestoreJournal): Promise<void> {
  await mkdir(workDir, { recursive: true })
  const file = journalPath(workDir)
  // Grava ao lado e troca: um diário pela metade seria pior que nenhum.
  await writeFile(`${file}.tmp`, JSON.stringify(journal, null, 2), 'utf8')
  await rename(`${file}.tmp`, file)
}

export async function readJournal(workDir: string): Promise<RestoreJournal | null> {
  try {
    const parsed = JSON.parse(await readFile(journalPath(workDir), 'utf8')) as RestoreJournal
    if (typeof parsed?.id !== 'string' || !Array.isArray(parsed.swaps)) return null
    return parsed
  } catch {
    return null
  }
}

export async function removeJournal(workDir: string): Promise<void> {
  await rm(journalPath(workDir), { force: true })
}

/**
 * Troca `target` por `replacement` (ou só tira o atual, com `null`). O diário
 * é gravado antes de mexer: se o app cair entre os dois passos, a volta sabe
 * onde está cada coisa.
 */
export async function swap(workDir: string, journal: RestoreJournal, target: string, replacement: string | null): Promise<void> {
  const had = await exists(target)
  const antes = had ? join(journal.root, 'antes', String(journal.swaps.length)) : null
  journal.swaps.push({ target, antes })
  await writeJournal(workDir, journal)
  if (antes) await move(target, antes)
  if (replacement) await move(replacement, target)
}

/** Desfaz as trocas, da última para a primeira. Continua mesmo se uma falhar; devolve as que falharam. */
export async function undoSwaps(journal: RestoreJournal, log: (line: string) => void): Promise<string[]> {
  const failed: string[] = []
  for (const entry of [...journal.swaps].reverse()) {
    try {
      if (entry.antes === null) {
        await rm(entry.target, { recursive: true, force: true })
      } else if (await exists(entry.antes)) {
        await rm(entry.target, { recursive: true, force: true })
        await move(entry.antes, entry.target)
      }
      // `antes` anotado mas ausente: o app caiu antes de mover — o original continua no lugar.
    } catch (error) {
      failed.push(entry.target)
      log(`restauração: não foi possível devolver ${entry.target}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return failed
}
