import { existsSync, statSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, isAbsolute, join, parse, resolve } from 'node:path'

/**
 * A pasta das memórias que o usuário escolheu (Configurações › Backup e dados).
 * Como no antigo "Salvar dados": quem escolhe `D:\OneDrive\agent-code` guarda as
 * memórias em `…\agent-code\memories`; quem escolhe uma pasta já chamada
 * `memories`, ou que já tem o índice MEMORY.md, usa ela mesma. Assim a leitura
 * recursiva do app (que importa todo .md da pasta) nunca varre Documentos ou a
 * pasta do usuário inteira.
 */
export function pastaDasMemorias(escolhida: string): string {
  const abs = resolve(escolhida)
  if (basename(abs).toLowerCase() === 'memories' || existsSync(join(abs, 'MEMORY.md'))) return abs
  return join(abs, 'memories')
}

/** null = pode usar; senão, a frase do motivo para o usuário. */
export function motivoPastaInvalida(escolhida: unknown): string | null {
  if (typeof escolhida !== 'string' || !escolhida.trim() || !isAbsolute(escolhida)) return 'Escolha uma pasta do computador.'
  const abs = resolve(escolhida)
  if (parse(abs).root === abs) return 'Escolha uma pasta, não o disco inteiro.'
  try {
    if (!statSync(abs).isDirectory()) return 'Isso é um arquivo. Escolha uma pasta.'
  } catch {
    return 'Essa pasta não existe mais. Escolha outra.'
  }
  return null
}

async function entradas(dir: string): Promise<import('node:fs').Dirent[]> {
  try {
    return await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

/** Quantos .md de memória há na pasta (sem o índice), até 3 níveis abaixo. */
export async function contarMemorias(dir: string, nivel = 0): Promise<number> {
  let n = 0
  for (const e of await entradas(dir)) {
    if (e.isFile() && /\.md$/i.test(e.name) && e.name.toUpperCase() !== 'MEMORY.MD') n++
    else if (e.isDirectory() && nivel < 3 && !e.name.startsWith('.')) n += await contarMemorias(join(dir, e.name), nivel + 1)
  }
  return n
}

const PULAR = new Set(
  ['node_modules', 'windows', 'program files', 'program files (x86)', 'programdata', '$recycle.bin',
    'system volume information', 'temp', 'tmp', 'cache', 'caches', 'packages', 'microsoft', 'google',
    'mozilla', 'dist', 'build', 'out', 'venv', 'site-packages', 'appdata'].map((s) => s.toLowerCase())
)

export interface PastaAchada {
  pasta: string
  memorias: number
  /** Lugar onde versões antigas do app guardavam as memórias: vem antes. */
  conhecida?: boolean
}

/**
 * Procura no computador pastas com memórias do app (as que têm MEMORY.md), fora
 * da pasta atual. Busca em largura com teto de tempo e de pastas, sem entrar em
 * pastas ocultas, de sistema ou de dependências. Lugares conhecidos de versões
 * antigas primeiro (outros apps, como o 2Dev, também usam MEMORY.md), depois
 * mais memórias.
 * ponytail: varredura limitada (5 s / 40 mil pastas); disco enorme pode ficar sem achar.
 */
export async function procurarPastasDeMemorias(
  raizes: string[],
  atual: string,
  extras: string[] = [],
  limite = { ms: 5000, pastas: 40000, profundidade: 6 }
): Promise<PastaAchada[]> {
  const fim = Date.now() + limite.ms
  const atualMin = resolve(atual).toLowerCase()
  const achadas = new Map<string, string>()
  const conhecidas = new Set<string>()
  const fila: Array<[string, number]> = raizes.map((r) => [r, 0])
  // Lugares conhecidos de versões antigas entram direto, mesmo dentro de pastas puladas.
  for (const x of extras) {
    if (!existsSync(join(x, 'MEMORY.md'))) continue
    achadas.set(resolve(x).toLowerCase(), resolve(x))
    conhecidas.add(resolve(x).toLowerCase())
  }
  let vistas = 0
  while (fila.length && Date.now() < fim && vistas < limite.pastas) {
    const [dir, prof] = fila.shift()!
    vistas++
    const lista = await entradas(dir)
    if (lista.some((e) => e.isFile() && e.name.toUpperCase() === 'MEMORY.MD')) {
      achadas.set(resolve(dir).toLowerCase(), resolve(dir))
      continue
    }
    if (prof >= limite.profundidade) continue
    for (const e of lista) {
      if (!e.isDirectory() || e.name.startsWith('.') || PULAR.has(e.name.toLowerCase())) continue
      fila.push([join(dir, e.name), prof + 1])
    }
  }
  const out: PastaAchada[] = []
  for (const [min, pasta] of achadas) {
    if (min === atualMin || min.startsWith(atualMin + '\\') || min.startsWith(atualMin + '/')) continue
    const memorias = await contarMemorias(pasta)
    if (memorias >= 3) out.push(conhecidas.has(min) ? { pasta, memorias, conhecida: true } : { pasta, memorias })
  }
  return out.sort((a, b) => Number(!!b.conhecida) - Number(!!a.conhecida) || b.memorias - a.memorias || a.pasta.localeCompare(b.pasta))
}
