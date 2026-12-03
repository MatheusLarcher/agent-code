/**
 * Logo escolhida pelo usuário para um projeto (pedido do usuário, 30/11): vence a achada na pasta
 * (projectIcon.ts). A imagem é COPIADA para `<dados do app>/project-icons/<hash da pasta>.<ext>` —
 * a pasta do projeto não é tocada, e apagar a imagem original não tira a logo.
 *
 * ponytail: só a barra lateral e quem lê pelo IPC `projectIcon` veem a escolhida; o celular e a cor
 * automática do projeto continuam usando a achada na pasta (findProjectIconFile).
 */
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
}
export const LOGO_EXTENSOES = Object.keys(MIME).map((e) => e.slice(1))
/** Logo maior que isto não entra (vira data URL na tela). */
export const LOGO_MAX_BYTES = 2 * 1024 * 1024

const chave = (cwd: string): string => {
  const norm = resolve(cwd)
  return createHash('sha1').update(process.platform === 'win32' ? norm.toLowerCase() : norm).digest('hex').slice(0, 16)
}

function arquivosDe(dir: string, cwd: string): string[] {
  const k = chave(cwd)
  try {
    return readdirSync(dir).filter((n) => n.startsWith(`${k}.`))
  } catch {
    return []
  }
}

/** A logo escolhida, como data URL; null sem escolha (ou arquivo ilegível). Nunca lança. */
export function lerLogoEscolhida(dir: string, cwd: string): string | null {
  const nome = arquivosDe(dir, cwd)[0]
  const mime = nome ? MIME[extname(nome).toLowerCase()] : undefined
  if (!nome || !mime) return null
  try {
    return `data:${mime};base64,${readFileSync(join(dir, nome)).toString('base64')}`
  } catch {
    return null
  }
}

/** Grava a logo escolhida (substitui a anterior). Lança com mensagem para o usuário se a imagem não serve. */
export function gravarLogoEscolhida(dir: string, cwd: string, origem: string): void {
  const ext = extname(origem).toLowerCase()
  if (!MIME[ext]) throw new Error(`Formato não aceito. Use ${LOGO_EXTENSOES.join(', ')}.`)
  if (statSync(origem).size > LOGO_MAX_BYTES) throw new Error('Imagem grande demais (máximo 2 MB).')
  mkdirSync(dir, { recursive: true })
  apagarLogoEscolhida(dir, cwd)
  copyFileSync(origem, join(dir, `${chave(cwd)}${ext}`))
}

export function apagarLogoEscolhida(dir: string, cwd: string): void {
  for (const nome of arquivosDe(dir, cwd)) rmSync(join(dir, nome), { force: true })
}
