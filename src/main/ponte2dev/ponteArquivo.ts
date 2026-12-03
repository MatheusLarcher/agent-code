// Descoberta do 2Dev (spec 2026-12-02-ponte-2dev-design.md, 3.1): o 2Dev grava
// ~/.2dev/ponte.json a cada subida com a porta e um token novo; o Agent Code lê
// ao montar cada sessão. Arquivo ausente, ilegível, de outra versão ou de um 2Dev
// que já fechou (pid morto) → sem servidor `2dev` nesta sessão.
import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { McpHttpServerConfig } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'

/** Nome do servidor na sessão: as ferramentas chegam como `mcp__2dev__*`. */
export const SERVIDOR_2DEV = '2dev'
export const PREFIXO_2DEV = `mcp__${SERVIDOR_2DEV}__`

/** O ponte.json tem uns 200 bytes; acima disso não é o arquivo do 2Dev. */
const TAMANHO_MAXIMO = 64 * 1024

const PonteArquivo = z.object({
  versao: z.literal(1),
  porta: z.number().int().min(1).max(65535),
  // Vai num header HTTP: só caracteres de token68 (o 2Dev usa base64url), sem CR/LF.
  token: z.string().regex(/^[A-Za-z0-9._~+/=-]{16,512}$/),
  pid: z.number().int().positive(),
  iniciadoEm: z.unknown().optional()
})

/** O que a sessão guarda do 2Dev que estava aberto quando ela subiu. */
export interface Ponte2dev {
  porta: number
  token: string
  /** Base das rotas: http://127.0.0.1:<porta>/ponte */
  base: string
}

export function caminhoPonte2dev(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  const override = env['PONTE_2DEV_ARQUIVO']?.trim()
  return override ? override : path.join(home, '.2dev', 'ponte.json')
}

/** `process.kill(pid, 0)` só testa: ESRCH = não existe; EPERM = existe, de outro usuário. */
export function pidVivo(pid: number, kill: (pid: number, sinal: 0) => void = (p, s) => { process.kill(p, s) }): boolean {
  try {
    kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException)?.code === 'EPERM'
  }
}

export interface LerPonteOpcoes {
  arquivo?: string
  pidVivo?: (pid: number) => boolean
}

/** Lê e valida o ponte.json. Nunca lança: qualquer problema → null (sessão sem o 2Dev). */
export async function lerPonte2dev(opcoes: LerPonteOpcoes = {}): Promise<Ponte2dev | null> {
  const arquivo = opcoes.arquivo ?? caminhoPonte2dev()
  let texto: string
  try {
    texto = await readFile(arquivo, 'utf8')
  } catch {
    return null
  }
  if (texto.length > TAMANHO_MAXIMO) return null
  let bruto: unknown
  try {
    bruto = JSON.parse(texto.replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
  const lido = PonteArquivo.safeParse(bruto)
  if (!lido.success) return null
  if (!(opcoes.pidVivo ?? pidVivo)(lido.data.pid)) return null
  const { porta, token } = lido.data
  return { porta, token, base: `http://127.0.0.1:${porta}/ponte` }
}

/** O servidor MCP HTTP `2dev` da sessão: o token da ponte e a conversa dona das chamadas. */
export function configServidor2dev(ponte: Ponte2dev, convId: string): McpHttpServerConfig {
  return {
    type: 'http',
    url: ponte.base,
    headers: { Authorization: `Bearer ${ponte.token}`, 'X-Conversa': convId }
  }
}

/** Linha do system prompt quando o 2Dev está aberto. */
export const PONTE_2DEV_HINT =
  'Ferramentas mcp__2dev__*: pedidos e cofre do 2Dev, agindo como a pessoa logada no 2Dev; ações que mudam algo pedem confirmação do usuário.'
