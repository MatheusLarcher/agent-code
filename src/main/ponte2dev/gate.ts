// Gate das ferramentas `mcp__2dev__*` (spec 2026-12-02-ponte-2dev-design.md, 3.3):
// antes de cada chamada o Agent Code pergunta ao 2Dev (`POST /ponte/preparar`) se
// ela passa direto, é negada ou precisa do cartão do usuário. O cartão vale mesmo
// com "Permitir tudo": a trava de verdade fica no 2Dev, que só executa a chave
// aprovada (`/ponte/aprovar`) e joga fora a recusada (`/ponte/descartar`).
import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { PREFIXO_2DEV, type Ponte2dev } from './ponteArquivo'

export const PONTE_TIMEOUT_MS = 10_000

export const MSG_SEM_CONEXAO = 'Não consegui falar com o 2Dev agora; ele está aberto?'
export const MSG_SEM_PONTE =
  'O 2Dev não estava aberto quando esta conversa começou. Abra o 2Dev e comece uma conversa nova para usar as ferramentas dele.'
export const MSG_TOKEN_VENCIDO =
  'O 2Dev foi reiniciado depois que esta conversa começou. Comece uma conversa nova para voltar a usar as ferramentas dele.'
export const MSG_INESPERADO = 'O 2Dev respondeu de um jeito inesperado; nada foi feito.'
export const MSG_RECUSOU = 'O usuário recusou.'

/** Chave que o cartão lê para escolher botão normal (`confirmar`) ou de segurar (`segurar`). */
export const CHAVE_CONFIRMACAO = '__confirmacao'

const RespostaPreparar = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('permitir') }),
  z.object({ tipo: z.literal('negar'), mensagem: z.string().min(1).max(4000) }),
  z.object({
    tipo: z.literal('perguntar'),
    classe: z.enum(['confirmar', 'segurar']),
    chave: z.string().min(1).max(512),
    exibir: z.record(z.string().max(200), z.string().max(8000))
  })
])

export type Decisao2dev =
  | { tipo: 'permitir' }
  | { tipo: 'negar'; mensagem: string }
  | { tipo: 'perguntar'; chave: string; exibir: Record<string, string> }

export interface ClientePonteOpcoes {
  fetch?: typeof fetch
  timeoutMs?: number
}

type ResultadoPost = { ok: true; corpo: unknown } | { ok: false; motivo: 'rede' | 'auth' | 'resposta' }

async function postar(
  ponte: Ponte2dev,
  rota: 'preparar' | 'aprovar' | 'descartar',
  corpo: unknown,
  opcoes: ClientePonteOpcoes
): Promise<ResultadoPost> {
  const fazer = opcoes.fetch ?? fetch
  let res: Response
  try {
    res = await fazer(`${ponte.base}/${rota}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ponte.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(opcoes.timeoutMs ?? PONTE_TIMEOUT_MS)
    })
  } catch {
    return { ok: false, motivo: 'rede' } // recusado, fora do ar ou estourou o tempo
  }
  if (res.status === 401 || res.status === 403) return { ok: false, motivo: 'auth' }
  if (!res.ok) return { ok: false, motivo: 'resposta' }
  try {
    return { ok: true, corpo: await res.json() }
  } catch {
    return { ok: false, motivo: 'resposta' }
  }
}

const MENSAGEM_FALHA = { rede: MSG_SEM_CONEXAO, auth: MSG_TOKEN_VENCIDO, resposta: MSG_INESPERADO } as const

/** Pergunta ao 2Dev o que fazer com uma chamada `mcp__2dev__*`. Nunca lança. */
export async function decidirPermissao2dev(
  toolName: string,
  input: Record<string, unknown>,
  ctx: { ponte: Ponte2dev | null; conversa: string },
  opcoes: ClientePonteOpcoes = {}
): Promise<Decisao2dev> {
  if (!ctx.ponte) return { tipo: 'negar', mensagem: MSG_SEM_PONTE }
  const ferramenta = toolName.startsWith(PREFIXO_2DEV) ? toolName.slice(PREFIXO_2DEV.length) : toolName
  const r = await postar(ctx.ponte, 'preparar', { ferramenta, entrada: input, conversa: ctx.conversa }, opcoes)
  if (!r.ok) return { tipo: 'negar', mensagem: MENSAGEM_FALHA[r.motivo] }
  const lido = RespostaPreparar.safeParse(r.corpo)
  if (!lido.success) return { tipo: 'negar', mensagem: MSG_INESPERADO }
  const d = lido.data
  if (d.tipo !== 'perguntar') return d
  // O cartão sempre tem o que mostrar como título e o tipo de botão vem da classe,
  // não de um campo que o 2Dev possa ter esquecido no `exibir`.
  return { tipo: 'perguntar', chave: d.chave, exibir: { Ação: ferramenta, ...d.exibir, [CHAVE_CONFIRMACAO]: d.classe } }
}

/** Libera a chave no 2Dev. `false` = não deu para avisar (a chamada não deve seguir). */
export async function aprovarPonte2dev(ponte: Ponte2dev, chave: string, opcoes: ClientePonteOpcoes = {}): Promise<boolean> {
  const r = await postar(ponte, 'aprovar', { chave }, opcoes)
  return r.ok && (r.corpo as { ok?: unknown } | null)?.ok === true
}

/** Joga a chave fora no 2Dev. Melhor esforço: o pendente também vence sozinho lá. */
export async function descartarPonte2dev(ponte: Ponte2dev, chave: string, opcoes: ClientePonteOpcoes = {}): Promise<void> {
  await postar(ponte, 'descartar', { chave }, opcoes)
}

/**
 * Embrulha o `resolve` do pendente do cartão: quem responder (usuário, prazo,
 * Stop) passa por aqui. Aprovado → avisa o 2Dev ANTES de liberar e libera com a
 * entrada original (não o `exibir`); qualquer outra coisa → descarta a chave.
 */
export function responderCartao2dev(
  ponte: Ponte2dev,
  chave: string,
  input: Record<string, unknown>,
  resolve: (r: PermissionResult) => void,
  opcoes: ClientePonteOpcoes = {}
): (r: PermissionResult) => void {
  let respondido = false
  return (r) => {
    if (respondido) return
    respondido = true
    if (r.behavior === 'allow') {
      void aprovarPonte2dev(ponte, chave, opcoes).then((ok) =>
        resolve(ok ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: MSG_SEM_CONEXAO })
      )
      return
    }
    void descartarPonte2dev(ponte, chave, opcoes)
    resolve({ ...r, message: r.message === 'Denied by user.' ? MSG_RECUSOU : r.message })
  }
}
