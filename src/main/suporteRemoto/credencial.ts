// A credencial deste PC do técnico no suporte remoto: `id` público e aleatório e `segredo`
// de 256 bits, criados uma vez e guardados CIFRADOS pelo sistema (safeStorage/DPAPI), no
// mesmo padrão da conta do GitHub. O exe do cliente guarda só o hash do segredo. O segredo
// sai daqui apenas no corpo do `parear` e da presença: nunca em log, status, chat ou config.
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import type { SuporteCredencial } from '../../shared/suporteRemoto'
import type { Codec } from '../github/githubAuthStore'

export const CREDENCIAL_KEY = 'agentcode.suporte-credencial.v1'

export interface CredencialDeps {
  read(key: string): Promise<string | null>
  write(key: string, value: string): Promise<void>
  codec: Codec
}

const credencialSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  segredo: z.string().regex(/^[A-Za-z0-9_-]{32,256}$/)
})
const envelopeSchema = z.object({ enc: z.string().min(1).max(16384).regex(/^[A-Za-z0-9+/]+={0,2}$/) })

function nova(): SuporteCredencial {
  return { id: randomBytes(18).toString('base64url'), segredo: randomBytes(32).toString('base64url') }
}

/** Uma por conjunto de deps: leitura e criação em fila, para duas chamadas juntas não criarem duas. */
export function cofreDaCredencial(deps: CredencialDeps): { obter(): Promise<SuporteCredencial | null> } {
  let cache: SuporteCredencial | null = null
  let fila: Promise<unknown> = Promise.resolve()
  const obter = async (): Promise<SuporteCredencial | null> => {
    // Sem a proteção do sistema não há credencial: conecta pedindo, nunca guarda em texto puro.
    if (!deps.codec.available()) return null
    if (cache) return { ...cache }
    const bruto = await deps.read(CREDENCIAL_KEY)
    if (bruto) {
      try {
        cache = credencialSchema.parse(JSON.parse(deps.codec.decrypt(envelopeSchema.parse(JSON.parse(bruto)).enc)))
        return { ...cache }
      } catch {
        /* indecifrável (chave do Windows recriada): a confiança antiga já não abre; cria outra */
      }
    }
    const criada = nova()
    await deps.write(CREDENCIAL_KEY, JSON.stringify({ enc: deps.codec.encrypt(JSON.stringify(criada)) }))
    cache = criada
    return { ...criada }
  }
  return {
    obter: () => {
      const resultado = fila.then(obter)
      fila = resultado.catch(() => undefined)
      return resultado.catch(() => null)
    }
  }
}
