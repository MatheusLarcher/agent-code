import { createHash } from 'node:crypto'
import {
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'

/**
 * A pasta de dados deixou de ser escolhida pelo usuário.
 *
 * Antes, "Salvar dados" apontava memórias, skills, cofre e planos para uma pasta
 * qualquer — quase sempre dentro do OneDrive, que travava arquivo no meio da
 * escrita e deixava um PC apagar o que o outro tinha gravado. Agora esses dados
 * moram numa pasta local fixa (`<raiz local da máquina>/dados`) e quem vai para a
 * nuvem é só o arquivo de backup.
 *
 * Na primeira abertura da versão nova a pasta antiga é COPIADA para a local,
 * conferida arquivo a arquivo (tamanho e hash) e só então passa a valer. A origem
 * nunca é apagada nem alterada: o outro PC segue funcionando até atualizar, e o
 * usuário apaga a pasta antiga quando quiser. Se a cópia falhar, o app continua
 * na pasta antiga e avisa.
 */

export const FIXED_DATA_DIRNAME = 'dados'
export const TRANSITION_MARKER = '.agent-code-transicao.json'

/** O que é levado: os dados do usuário. `backups/` (dumps antigos) fica onde está
 *  e `native/` é um atalho recriado na abertura. */
export const TRANSITION_FOLDERS = ['memories', 'skills', 'vault', 'planning'] as const

export interface TransitionMarker {
  version: 1
  /** A pasta antiga, de onde os dados vieram; null numa instalação nova. */
  from: string | null
  at: string
  files: number
  bytes: number
}

export type TransitionStatus =
  /** Já tinha sido feita numa abertura anterior. */
  | 'ja-feita'
  /** Instalação nova: nada a copiar. */
  | 'nova'
  | 'copiada'
  /** A cópia não conferiu: o app segue na pasta antiga. */
  | 'falhou'

export interface TransitionResult {
  /** A pasta de dados em uso nesta abertura. */
  dir: string
  status: TransitionStatus
  /** A pasta antiga (os backups antigos do banco continuam lá). */
  from: string | null
  files: number
  bytes: number
  error?: string
}

export interface TransitionOptions {
  /** `<raiz local da máquina>/dados`. */
  fixedDir: string
  /** A pasta do ponteiro antigo (ou a padrão em Documentos); null se não existe. */
  legacyDir: string | null
  now?: () => Date
  log?: (line: string) => void
  /** Só nos testes: a cópia de um arquivo (para forçar falha no meio). */
  copyFile?: (source: string, target: string) => void
}

function readMarker(dir: string): TransitionMarker | null {
  try {
    const parsed = JSON.parse(readFileSync(join(dir, TRANSITION_MARKER), 'utf8')) as Partial<TransitionMarker>
    if (parsed.version !== 1 || typeof parsed.at !== 'string') return null
    return {
      version: 1,
      from: typeof parsed.from === 'string' ? parsed.from : null,
      at: parsed.at,
      files: Number(parsed.files) || 0,
      bytes: Number(parsed.bytes) || 0
    }
  } catch {
    return null
  }
}

function writeMarker(dir: string, marker: TransitionMarker): void {
  const temp = join(dir, `${TRANSITION_MARKER}.tmp-${process.pid}`)
  writeFileSync(temp, JSON.stringify(marker, null, 2), 'utf8')
  renameSync(temp, join(dir, TRANSITION_MARKER))
}

/** Hash em pedaços: um vídeo anexado a um plano não pode ir inteiro para a memória. */
function sha256(file: string): string {
  const hash = createHash('sha256')
  const buffer = Buffer.allocUnsafe(1024 * 1024)
  const fd = openSync(file, 'r')
  try {
    for (let read = readSync(fd, buffer, 0, buffer.length, null); read > 0; read = readSync(fd, buffer, 0, buffer.length, null)) {
      hash.update(buffer.subarray(0, read))
    }
  } finally {
    closeSync(fd)
  }
  return hash.digest('hex')
}

/** Os arquivos de uma árvore, relativos a ela. Link simbólico não é seguido nem copiado. */
function listFiles(root: string, rel = ''): { files: string[]; skipped: string[] } {
  const files: string[] = []
  const skipped: string[] = []
  for (const name of readdirSync(join(root, rel)).sort((a, b) => a.localeCompare(b))) {
    const relPath = rel ? `${rel}/${name}` : name
    const info = lstatSync(join(root, relPath))
    if (info.isSymbolicLink()) skipped.push(relPath)
    else if (info.isDirectory()) {
      const inner = listFiles(root, relPath)
      files.push(...inner.files)
      skipped.push(...inner.skipped)
    } else if (info.isFile() && !/^\.secret-vault-.*\.tmp$/.test(name)) files.push(relPath)
  }
  return { files, skipped }
}

/** Pastas vazias também vão: `memories/` e `skills/` existem mesmo sem nada dentro. */
function listDirs(root: string, rel = ''): string[] {
  const dirs: string[] = []
  for (const name of readdirSync(join(root, rel))) {
    const relPath = rel ? `${rel}/${name}` : name
    const info = lstatSync(join(root, relPath))
    if (info.isDirectory() && !info.isSymbolicLink()) dirs.push(relPath, ...listDirs(root, relPath))
  }
  return dirs
}

function hasData(dir: string): boolean {
  return TRANSITION_FOLDERS.some((name) => {
    try {
      return readdirSync(join(dir, name)).length > 0
    } catch {
      return false
    }
  })
}

function isEmptyDir(dir: string): boolean {
  try {
    return readdirSync(dir).length === 0
  } catch {
    return false
  }
}

/**
 * Decide a pasta de dados desta abertura e, se for a primeira vez na versão
 * nova, faz a cópia. Síncrono: roda antes de qualquer leitura de memória, skill
 * ou cofre, e ninguém pode ver a pasta pela metade.
 */
export function resolveDataDir(options: TransitionOptions): TransitionResult {
  const fixedDir = resolve(options.fixedDir)
  const legacy = options.legacyDir ? resolve(options.legacyDir) : null
  const now = options.now ?? (() => new Date())
  const log = options.log ?? (() => undefined)
  const copy = options.copyFile ?? copyFileSync

  const done = readMarker(fixedDir)
  if (done) return { dir: fixedDir, status: 'ja-feita', from: done.from, files: done.files, bytes: done.bytes }

  const fresh = (from: string | null): TransitionResult => {
    mkdirSync(fixedDir, { recursive: true })
    writeMarker(fixedDir, { version: 1, from, at: now().toISOString(), files: 0, bytes: 0 })
    return { dir: fixedDir, status: 'nova', from, files: 0, bytes: 0 }
  }

  if (!legacy || legacy === fixedDir || !existsSync(legacy)) return fresh(null)
  // A pasta antiga existe mas não tem dado nenhum: guarda só de onde viriam os
  // backups antigos do banco.
  if (!hasData(legacy)) return fresh(existsSync(join(legacy, 'backups')) ? legacy : null)

  const staging = `${fixedDir}.copiando`
  try {
    // Uma pasta local com dados e sem o marcador não foi criada por esta cópia:
    // nunca é sobrescrita.
    if (existsSync(fixedDir) && !isEmptyDir(fixedDir)) {
      throw new Error(`A pasta local ${fixedDir} já tem arquivos e não foi criada por esta cópia.`)
    }
    rmSync(staging, { recursive: true, force: true })
    mkdirSync(staging, { recursive: true })
    let files = 0
    let bytes = 0
    for (const folder of TRANSITION_FOLDERS) {
      const source = join(legacy, folder)
      if (!existsSync(source) || !statSync(source).isDirectory()) continue
      mkdirSync(join(staging, folder), { recursive: true })
      for (const dir of listDirs(source)) mkdirSync(join(staging, folder, dir), { recursive: true })
      const listed = listFiles(source)
      for (const skipped of listed.skipped) log(`transição: atalho não copiado: ${folder}/${skipped}`)
      for (const rel of listed.files) {
        const from = join(source, rel)
        const to = join(staging, folder, rel)
        copy(from, to)
        // Conferência arquivo a arquivo: tamanho e conteúdo. Qualquer diferença
        // derruba a cópia inteira — o app não troca de pasta com dado faltando.
        const size = statSync(from).size
        if (statSync(to).size !== size || sha256(to) !== sha256(from)) {
          throw new Error(`O arquivo ${folder}/${rel} não conferiu depois da cópia.`)
        }
        files++
        bytes += size
      }
      const copied = listFiles(join(staging, folder)).files.length
      if (copied !== listed.files.length) throw new Error(`A pasta ${folder} tem ${listed.files.length} arquivos e a cópia ficou com ${copied}.`)
    }
    if (existsSync(fixedDir)) rmSync(fixedDir, { recursive: true, force: true })
    renameSync(staging, fixedDir)
    writeMarker(fixedDir, { version: 1, from: legacy, at: now().toISOString(), files, bytes })
    log(`transição: ${files} arquivo(s) copiados de ${legacy} para ${fixedDir}; a pasta antiga ficou como estava`)
    return { dir: fixedDir, status: 'copiada', from: legacy, files, bytes }
  } catch (error) {
    rmSync(staging, { recursive: true, force: true })
    const message = error instanceof Error ? error.message : String(error)
    log(`transição: a cópia de ${legacy} para ${fixedDir} falhou (${message}); o app continua na pasta antiga`)
    return { dir: legacy, status: 'falhou', from: legacy, files: 0, bytes: 0, error: message }
  }
}
