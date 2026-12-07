/** Só para testes: um `gitStatus` que muda a cada leitura — todo turno conta como "escreveu" (poEscrita.ts). */
export function escreveuSempre(): (cwd: string) => Promise<string> {
  let n = 0
  return async () => `M ${n++}`
}
