import { isSeen, useOtherBranches } from './branchStore'
import { openGitBranches } from './gitDialogs'
import { IconGitBranch } from './GitIcons'
import './git.css'
import './branches.css'

/** O número roxo: commits de outras branches. Cinza quando tudo já foi visto. */
export function BranchSignal({ cwd }: { cwd: string }): JSX.Element | null {
  // Quem desenha este sinal já pede a leitura; aqui só consulta o que há.
  const data = useOtherBranches(cwd, null)
  if (!data?.branches.length) return null
  const total = data.branches.reduce((sum, b) => sum + b.count, 0)
  const seen = data.branches.every((b) => isSeen(cwd, b))
  const tip = total === 1 ? '1 commit em outras branches' : `${total} commits em outras branches`
  return (
    <button type="button" className={`gs branches${seen ? ' seen' : ''}`} data-tip={tip} aria-label={tip} onClick={() => openGitBranches(cwd)}>
      <IconGitBranch />
      {total}
    </button>
  )
}
