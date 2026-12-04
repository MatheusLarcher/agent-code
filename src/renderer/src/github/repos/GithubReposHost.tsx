import { useUI } from '../../ui/UiProvider'
import { GithubReposDialog } from './GithubReposDialog'
import { ProjectOriginMenu } from './ProjectOriginMenu'
import { useProjectOrigin } from './projectOrigin'

interface Props {
  /** O mesmo caminho do "Abrir pasta como projeto" (openBlankOrCreate). */
  onOpenFolder(path: string): void
  /** O seletor de pasta de sempre (pickAndOpen). */
  onPickFolder(): void
}

/** Montado uma vez no App: o menu do "+" de Projetos e a janela dos projetos do GitHub. */
export function GithubReposHost({ onOpenFolder, onPickFolder }: Props): JSX.Element {
  const { repos } = useProjectOrigin()
  const { notify } = useUI()
  return (
    <>
      <ProjectOriginMenu onPickFolder={onPickFolder} />
      {repos && <GithubReposDialog onOpen={onOpenFolder} notify={notify} />}
    </>
  )
}
