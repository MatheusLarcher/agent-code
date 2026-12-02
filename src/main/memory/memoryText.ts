/**
 * Funções puras de texto das memórias (termos e resumo). Ficam num módulo sem
 * dependências para o worker de varredura (memoryScanWorker.ts) usar as MESMAS
 * regras do processo main sem carregar o cache inteiro.
 */

const STOP_WORDS = new Set(['a', 'ao', 'as', 'com', 'da', 'de', 'do', 'e', 'em', 'eu', 'me', 'na', 'no', 'o', 'os', 'para', 'por', 'que', 'um', 'uma'])

export function normalizedTerms(text: string): string[] {
  return [...new Set(text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])]
    .filter((term) => !STOP_WORDS.has(term))
}

export function memorySummary(markdown: string, filename: string): { title: string; hook: string } {
  const title = /^#\s+(.+)$/m.exec(markdown)?.[1]?.trim() || filename.replace(/\.md$/i, '').replace(/-/g, ' ')
  const hook =
    /^description:\s*(.+)$/m.exec(markdown)?.[1]?.trim().replace(/^['"]|['"]$/g, '') ||
    'Feedback aprendido com o usuário'
  return { title, hook }
}

/** Termos de metadados (pastas + título + gancho + caminho) de um arquivo. */
export function metaTermsOf(file: { folders: string[]; title: string; hook: string; relPath: string }): string[] {
  return normalizedTerms(`${file.folders.join(' ')} ${file.title} ${file.hook} ${file.relPath}`)
}
