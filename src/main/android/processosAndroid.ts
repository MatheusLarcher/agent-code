/**
 * O que muda por sistema nas ferramentas do Android (androidEnv.ts): como matar
 * a árvore de processos e o que dizer quando a extração falha.
 */

/** Como matar a árvore: taskkill /T no Windows, o grupo (pid negativo) no Linux, só o filho no Mac. */
export function killTreePlan(pid: number, platform: NodeJS.Platform):
  | { kind: 'taskkill'; args: string[] }
  | { kind: 'grupo'; pid: number }
  | { kind: 'filho' } {
  if (platform === 'win32') return { kind: 'taskkill', args: ['/pid', String(pid), '/T', '/F'] }
  if (platform === 'linux') return { kind: 'grupo', pid: -pid }
  return { kind: 'filho' }
}

/** Mensagem da extração que falhou; sem o programa `unzip` (Linux recém-instalado), diz o que instalar. */
export function unzipFailureMessage(zip: string, out: string, platform: NodeJS.Platform): string {
  if (platform !== 'win32' && /ENOENT/.test(out) && /unzip/.test(out)) {
    return 'O programa "unzip" não está instalado neste computador e é preciso para extrair as ferramentas do Android. ' +
      'Instale com: sudo apt install unzip'
  }
  return `Falha ao extrair ${zip}: ${out.slice(-300)}`
}
