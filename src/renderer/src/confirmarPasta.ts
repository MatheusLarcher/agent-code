/** Confirmação ao apontar uma pasta como projeto: mostra o caminho e o que há dentro. */
import type { FolderContents } from '@shared/ipc'
import type { ConfirmOptions } from './ui/UiProvider'

const lista = (nomes: string[], total: number): string =>
  [...nomes, ...(total > nomes.length ? [`e mais ${total - nomes.length}`] : [])].join('\n')

/** Texto do aviso; null = pasta vazia, nada a avisar. `conteudo` null = não deu para ler a pasta. */
export function avisoDaPasta(pasta: string, conteudo: FolderContents | null): Pick<ConfirmOptions, 'message' | 'detail'> | null {
  if (!conteudo) return { message: 'Não foi possível ver o que há nesta pasta. Confira se o caminho está certo.', detail: pasta }
  if (conteudo.totalProjetos > 0) {
    const n = conteudo.totalProjetos
    return {
      message: `Atenção: esta pasta tem ${n === 1 ? 'outro projeto' : `${n} projetos`} dentro. Se você queria ${n === 1 ? 'ele' : 'um deles'}, cancele e escolha a pasta do projeto.`,
      detail: `${pasta}\n\n${lista(conteudo.projetos, n)}`
    }
  }
  if (conteudo.total === 0) return null
  return { message: 'Esta pasta já tem arquivos. Confira se é a pasta certa.', detail: `${pasta}\n\n${lista(conteudo.nomes, conteudo.total)}` }
}

/** true = pode usar a pasta (vazia, ou o usuário confirmou). */
export async function confirmarPasta(
  pasta: string,
  ler: (pasta: string) => Promise<FolderContents>,
  confirmar: (o: ConfirmOptions) => Promise<boolean>
): Promise<boolean> {
  const aviso = avisoDaPasta(pasta, await ler(pasta).catch(() => null))
  return !aviso || confirmar({ title: 'Usar esta pasta?', ...aviso, confirmLabel: 'Usar esta pasta' })
}
