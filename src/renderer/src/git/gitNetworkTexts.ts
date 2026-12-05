import type { GitNetworkCode, GitNetworkResult } from '@shared/gitNetwork'

const failures: Record<GitNetworkCode, string> = {
  'invalid-input': 'Não foi possível identificar este projeto. Abra a pasta novamente.',
  'not-repo': 'Esta pasta ainda não tem um histórico de mudanças.',
  'no-origin': 'Este projeto ainda não tem um endereço para enviar ou baixar.',
  'no-branch': 'Escolha uma linha de trabalho do projeto antes de enviar.',
  'connect-github': 'Conecte sua conta do GitHub para continuar.',
  'unsafe-remote': 'Este projeto usa outro tipo de acesso. Peça para o agente conferir a conexão.',
  'unsafe-upstream': 'O destino desta linha de trabalho precisa ser conferido pelo agente.',
  busy: 'O agente ainda está trabalhando neste projeto. Espere terminar para baixar.',
  diverged: 'Há mudanças salvas aqui e no GitHub. O agente pode juntar as duas versões sem perder seu trabalho.',
  'local-changes': 'Alguns arquivos mudaram aqui e também no GitHub. O download foi interrompido para preservar seu trabalho.',
  'fetch-failed': 'Não foi possível consultar as atualizações. Confira sua conexão e tente novamente.',
  'push-rejected': 'Há atualizações no GitHub. Baixe (pull) antes de enviar.',
  'push-failed': 'Não foi possível enviar para o GitHub. Confira sua conexão e tente novamente.',
  'commit-failed': 'Não foi possível salvar as mudanças. Peça para o agente conferir o projeto.',
  'operation-failed': 'Não foi possível concluir. Tente novamente ou peça para o agente conferir.'
}
export const networkFailureText = (result: GitNetworkResult): string => failures[result.code ?? 'operation-failed'] ?? failures['operation-failed']
export const safeNetworkFiles = (result: GitNetworkResult): string[] => (result.files ?? []).slice(0, 100).map((path) => path.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 500))
const count = (n: number | undefined): number => Number.isSafeInteger(n) && n! >= 0 ? n! : 0
export function networkCounts(result: GitNetworkResult): string {
  return `${count(result.ahead ?? result.state?.ahead)} salvamento(s) aqui; ${count(result.behind ?? result.state?.behind)} atualização(ões) no GitHub.`
}
export function askAgentNetwork(result: GitNetworkResult, mode: 'push' | 'pull' | 'save'): string {
  const files = safeNetworkFiles(result)
  return `Não consegui ${mode === 'pull' ? 'baixar as atualizações (pull)' : mode === 'push' ? 'enviar os salvamentos (push)' : 'salvar e enviar (commit + push)'} deste projeto. ${networkFailureText(result)}\n${networkCounts(result)}\n${result.committed ? 'As mudanças já foram salvas: não faça outro commit dos mesmos arquivos.\n' : ''}${files.length ? `Arquivos envolvidos: ${files.map((p) => JSON.stringify(p)).join(', ')}.\n` : ''}Confira o estado atual e junte as duas versões sem perder meu trabalho. Não descarte arquivos, não force o envio e não guarde minhas mudanças automaticamente.`
}
