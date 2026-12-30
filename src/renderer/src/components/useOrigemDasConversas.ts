import { useEffect, useMemo, useRef, useState } from 'react'

/** A conversa que chega pela nuvem pode aparecer antes do registro que diz de qual PC ela é. */
const DE_NOVO_MS = 60_000

/**
 * id → nome do PC de onde a conversa veio ('' = outro PC, nome desconhecido), só das que vieram
 * de outro. Vazio com o banco da nuvem desligado. Pergunta ao main só o que ainda não sabe.
 */
export function useOrigemDasConversas(ids: Iterable<string>): ReadonlyMap<string, string> {
  const chave = [...ids].join('\n')
  const [origens, setOrigens] = useState<ReadonlyMap<string, string | null>>(new Map())
  const sabidas = useRef(origens)
  sabidas.current = origens
  useEffect(() => {
    if (!chave || !window.api?.conversationOrigins) return
    let vivo = true
    const perguntar = async (): Promise<void> => {
      const faltam = chave.split('\n').filter((id) => !sabidas.current.has(id))
      const novas = await window.api.conversationOrigins(faltam).catch(() => undefined)
      if (!vivo || novas === undefined) return
      if (novas === null) setOrigens((antes) => (antes.size ? new Map() : antes))
      else if (Object.keys(novas).length) setOrigens((antes) => new Map([...antes, ...Object.entries(novas)]))
    }
    void perguntar()
    const timer = setInterval(() => void perguntar(), DE_NOVO_MS)
    return () => {
      vivo = false
      clearInterval(timer)
    }
  }, [chave])
  return useMemo(() => new Map([...origens].filter((o): o is [string, string] => o[1] !== null)), [origens])
}
