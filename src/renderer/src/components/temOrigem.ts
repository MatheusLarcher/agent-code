/** O projeto tem repositório remoto (origin)? `null` enquanto não se sabe. Cache por pasta (o git é lido uma vez). */
import { useEffect, useState } from 'react'

const cache = new Map<string, boolean>()

export function useTemOrigem(pasta: string, ler: (p: string) => Promise<{ hasOrigin: boolean }> = (p) => window.api?.gitNetworkInfo?.(p) ?? Promise.reject(new Error('sem api'))): boolean | null {
  const [tem, setTem] = useState<boolean | null>(() => cache.get(pasta) ?? null)
  useEffect(() => {
    if (cache.has(pasta)) return setTem(cache.get(pasta)!)
    let vivo = true
    void ler(pasta)
      .then((info) => {
        cache.set(pasta, info.hasOrigin)
        if (vivo) setTem(info.hasOrigin)
      })
      .catch(() => undefined)
    return () => {
      vivo = false
    }
  }, [pasta, ler])
  return tem
}

export function __limparCacheOrigem(): void {
  cache.clear()
}
