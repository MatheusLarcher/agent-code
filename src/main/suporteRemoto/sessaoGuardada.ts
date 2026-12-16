// A sessão de suporte aberta, guardada CIFRADA pelo sistema (safeStorage/DPAPI) para o app
// retomá-la depois de reiniciar (atualização, travada, fechar e abrir). Sem isso o token
// sumia com o processo, a sessão ficava presa no relay e o código do cliente respondia
// "ocupado" até o programa dele cair. Sem a proteção do sistema, nada é guardado.
import { z } from 'zod'
import type { SuporteInfoExe } from '../../shared/suporteRemoto'
import type { Codec } from '../github/githubAuthStore'
import { SESSAO_RE, TOKEN_RE, validarInfo } from './relay'

export const SESSAO_GUARDADA_KEY = 'agentcode.suporte-sessao.v1'

export interface SessaoGuardada {
  /** Relay onde a sessão foi aberta: outra base (teste) não retoma. */
  base: string
  sessao: string
  token: string
  codigo: string
  convId: string
  /** As outras conversas que também usavam a sessão. */
  outras?: string[]
  info: SuporteInfoExe
}

export interface GuardaDaSessao {
  ler(): Promise<SessaoGuardada | null>
  /** null apaga. Falha de gravação não derruba a sessão. */
  guardar(sessao: SessaoGuardada | null): Promise<void>
}

export interface GuardaDeps {
  read(key: string): Promise<string | null>
  write(key: string, value: string): Promise<void>
  codec: Codec
}

const sessaoSchema = z.object({
  base: z.string().min(1).max(512),
  sessao: z.string().regex(SESSAO_RE),
  token: z.string().regex(TOKEN_RE),
  codigo: z.string().regex(/^\d{6,12}$/),
  convId: z.string().min(1).max(200),
  outras: z.array(z.string().min(1).max(200)).max(100).optional(),
  info: z.unknown()
})
const envelopeSchema = z.object({ enc: z.string().min(1).max(16384).regex(/^[A-Za-z0-9+/]+={0,2}$/) })

export function guardaDaSessao(deps: GuardaDeps): GuardaDaSessao {
  let fila: Promise<unknown> = Promise.resolve()
  const emFila = <T>(passo: () => Promise<T>): Promise<T> => {
    const resultado = fila.then(passo)
    fila = resultado.catch(() => undefined)
    return resultado
  }
  return {
    ler: () =>
      emFila(async () => {
        if (!deps.codec.available()) return null
        const bruto = await deps.read(SESSAO_GUARDADA_KEY)
        if (!bruto) return null
        const dados = sessaoSchema.parse(JSON.parse(deps.codec.decrypt(envelopeSchema.parse(JSON.parse(bruto)).enc)))
        return { ...dados, info: validarInfo(dados.info) }
      }).catch(() => null),
    guardar: (sessao) =>
      emFila(async () => {
        if (!sessao) return deps.write(SESSAO_GUARDADA_KEY, '')
        if (!deps.codec.available()) return
        await deps.write(SESSAO_GUARDADA_KEY, JSON.stringify({ enc: deps.codec.encrypt(JSON.stringify(sessao)) }))
      }).catch(() => undefined)
  }
}
