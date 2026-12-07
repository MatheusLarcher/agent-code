/** Onde o agente da conversa trabalha: a pasta da tarefa ou, se ela não existe neste PC, a do projeto. */
export async function pastaDoAgente(
  cwd: string,
  cwdProjeto: string | undefined,
  ehPasta: (p: string) => Promise<boolean>
): Promise<{ pasta: string; caiuNoProjeto: boolean }> {
  if (!cwdProjeto || cwdProjeto === cwd || (await ehPasta(cwd))) return { pasta: cwd, caiuNoProjeto: false }
  return (await ehPasta(cwdProjeto)) ? { pasta: cwdProjeto, caiuNoProjeto: true } : { pasta: cwd, caiuNoProjeto: false }
}
