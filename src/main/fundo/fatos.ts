import { open, stat } from 'node:fs/promises'
import type { FatosFundo } from './avaliar'
import type { TrabalhoFundo } from './tipos'

const FIM_BYTES = 4096

/** O processo existe? kill(pid, 0) não mata: só testa. ESRCH = morto; EPERM = vivo (de outro usuário). */
function pidVivo(pid: number | null): boolean | null {
  if (pid === null) return null
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'ESRCH') return false
    if (code === 'EPERM') return true
    return null
  }
}

async function lerFim(caminho: string, tamanho: number): Promise<string> {
  const inicio = Math.max(0, tamanho - FIM_BYTES)
  const fh = await open(caminho, 'r')
  try {
    const buf = Buffer.alloc(tamanho - inicio)
    const { bytesRead } = await fh.read(buf, 0, buf.length, inicio)
    return buf.subarray(0, bytesRead).toString('utf8')
  } finally {
    await fh.close()
  }
}

/** Junta o que dá para ver do trabalho agora. Nunca lança. */
export async function coletarFatos(t: TrabalhoFundo): Promise<FatosFundo> {
  const fatos: FatosFundo = { pidVivo: pidVivo(t.pid), logExiste: false, logMtimeMs: null, logFim: '' }
  if (!t.log) return fatos
  try {
    const st = await stat(t.log)
    if (!st.isFile()) return fatos
    fatos.logExiste = true
    fatos.logMtimeMs = st.mtimeMs
    fatos.logFim = await lerFim(t.log, st.size)
  } catch {
    // log ausente ou ilegível: fica como não existe / sem texto
  }
  return fatos
}
